/**
 * ReActLoop — The core agent reasoning loop (Reason → Act → Observe)
 */

import type { EventEmitter } from 'eventemitter3';
import type {
  ILLMClient, NexusConfig, AgentResult, SkillCallRecord,
  LLMMessage, GoalDNA, ISkill, SkillInput,
} from '@nexusagent/core';
import type { SkillRegistry } from '@nexusagent/skills';
import type { GoalDNAEngine } from '@nexusagent/goaldna';
import type { MemoryManager } from '@nexusagent/memory';
import { buildSystemPrompt } from './system-prompt.js';

const MAX_ITERATIONS = 15;

export class ReActLoop {
  private llmClient: ILLMClient;
  private skillRegistry: SkillRegistry;
  private goalDNAEngine: GoalDNAEngine;
  private memoryManager: MemoryManager;
  private masteryBus: EventEmitter;
  private config: NexusConfig;

  /**
   * @param llmClient - LLM client
   * @param skillRegistry - Skill registry
   * @param goalDNAEngine - GoalDNA engine
   * @param memoryManager - Memory manager
   * @param masteryBus - Event emitter for mastery events
   * @param config - NexusConfig
   */
  constructor(
    llmClient: ILLMClient,
    skillRegistry: SkillRegistry,
    goalDNAEngine: GoalDNAEngine,
    memoryManager: MemoryManager,
    masteryBus: EventEmitter,
    config: NexusConfig,
  ) {
    this.llmClient = llmClient;
    this.skillRegistry = skillRegistry;
    this.goalDNAEngine = goalDNAEngine;
    this.memoryManager = memoryManager;
    this.masteryBus = masteryBus;
    this.config = config;
  }

  /**
   * Run the ReAct loop for a given user input
   * @param input - User's text input
   * @param onChunk - Optional streaming callback
   * @returns AgentResult with output and execution details
   */
  async run(input: string, onChunk?: (chunk: string) => void): Promise<AgentResult> {
    const startTime = Date.now();
    const skillCalls: SkillCallRecord[] = [];

    // Step 1: Build GoalDNA
    let goal: GoalDNA;
    try {
      goal = await this.goalDNAEngine.process(input, this.config);
    } catch {
      // Fallback if GoalDNA fails
      goal = {
        id: 'fallback',
        raw_input: input,
        intent: input,
        success_criteria: ['Task completed'],
        constraints: [],
        complexity_score: 5,
        root: {
          id: 'root', title: input, description: input, children: [],
          is_risk_node: false, status: 'pending', success_criteria: 'Done',
        },
        dependency_graph: {},
        risk_nodes: [],
        execution_log: [],
        audit_trail: '',
        created_at: new Date().toISOString(),
        status: 'pending',
      };
    }

    // Step 2: Get memory context
    const memoryResult = await this.memoryManager.recall({ q: input, tier: 'all', limit: 5 });

    // Step 3: Build system prompt
    const skills = this.skillRegistry.list();
    const systemPrompt = buildSystemPrompt(this.config, skills, goal, memoryResult.entries);

    // Step 4: Start ReAct loop
    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: input },
    ];

    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
      // Call LLM
      let response: string;
      try {
        response = await this.llmClient.complete(messages, {
          temperature: 0.5,
          max_tokens: 2048,
        });
      } catch (error: unknown) {
        const err = error as Error;
        return {
          output: `LLM error: ${err.message}`,
          goal_id: goal.id,
          skill_calls: skillCalls,
          total_time_ms: Date.now() - startTime,
          success: false,
        };
      }

      // Check for final answer — only stream the clean answer text
      const answerMatch = response.match(/<answer>([\s\S]*?)<\/answer>/);
      if (answerMatch) {
        const cleanAnswer = answerMatch[1].trim();
        if (onChunk) {
          onChunk(cleanAnswer);
        }
        return {
          output: cleanAnswer,
          goal_id: goal.id,
          skill_calls: skillCalls,
          total_time_ms: Date.now() - startTime,
          success: true,
        };
      }

      // Check for skill action
      const actMatch = response.match(/<act skill="([^"]+)">([\s\S]*?)<\/act>/);
      if (actMatch) {
        const skillName = actMatch[1];
        const skillInputStr = actMatch[2].trim();

        // Notify user which skill is being used
        if (onChunk) {
          onChunk(`[Using skill: ${skillName}]\n`);
        }

        const skill = this.skillRegistry.get(skillName);
        if (!skill) {
          messages.push({ role: 'assistant', content: response });
          messages.push({ role: 'user', content: `Skill "${skillName}" not found. Available skills: ${skills.map((s: ISkill) => s.name).join(', ')}` });
          continue;
        }

        // Parse skill input
        let skillContext: Record<string, unknown> = {};
        try {
          skillContext = JSON.parse(skillInputStr);
        } catch {
          skillContext = { raw: skillInputStr };
        }

        const skillInput: SkillInput = {
          task: skillInputStr,
          context: skillContext,
          config: this.config,
        };

        // Execute skill
        const skillStart = Date.now();
        const result = await skill.execute(skillInput);

        const callRecord: SkillCallRecord = {
          skill: skillName,
          input: skillInputStr,
          output: JSON.stringify(result.output).slice(0, 2000),
          success: result.success,
          duration_ms: Date.now() - skillStart,
        };
        skillCalls.push(callRecord);

        // Append to conversation
        messages.push({ role: 'assistant', content: response });
        messages.push({
          role: 'user',
          content: `Skill "${skillName}" ${result.success ? 'succeeded' : 'failed'}.\nResult: ${JSON.stringify(result.output).slice(0, 2000)}${result.error ? `\nError: ${result.error}` : ''}\n\nContinue with the next step or provide a final answer.`,
        });
        continue;
      }

      // No action or answer found — prompt LLM to take action
      messages.push({ role: 'assistant', content: response });
      messages.push({
        role: 'user',
        content: 'Please take an action using <act skill="..."> or provide a final answer using <answer>.',
      });
    }

    // Max iterations reached
    return {
      output: 'Agent reached maximum iteration limit. Partial results may be available.',
      goal_id: goal.id,
      skill_calls: skillCalls,
      total_time_ms: Date.now() - startTime,
      success: false,
    };
  }
}
