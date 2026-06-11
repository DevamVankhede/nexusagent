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

export class ReActLoop {
  private llmClient: ILLMClient;
  private skillRegistry: SkillRegistry;
  private goalDNAEngine: GoalDNAEngine;
  private memoryManager: MemoryManager;
  private masteryBus: EventEmitter;
  private config: NexusConfig;
  private _lastResponses?: string[];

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
    this._lastResponses = [];
    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: input },
    ];

    const maxIterations = this.config.maxIterations ?? 15;
    for (let iteration = 0; iteration < maxIterations; iteration++) {
      // Call LLM
      let response: string;
      try {
        response = await this.llmClient.complete(messages, {
          temperature: 0.5,
          max_tokens: this.config.maxTokens ?? 2048,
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

      // Check for skill action FIRST (before answer)
      const actMatch = response.match(/<act skill="([^"]+)">([\s\S]*?)<\/act>/);
      if (actMatch) {
        const skillName = actMatch[1];
        const skillInputStr = actMatch[2].trim();

        // Show a professional status message
        if (onChunk) {
          const friendlyMsg = this.getFriendlyMessage(skillName, skillInputStr);
          onChunk(`${friendlyMsg}\n`);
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

        // Append to conversation — format output as readable text
        messages.push({ role: 'assistant', content: response });
        const outputText = this.formatSkillOutput(result.output);
        messages.push({
          role: 'user',
          content: `Skill "${skillName}" ${result.success ? 'succeeded' : 'failed'}.\nResult:\n${outputText}${result.error ? `\nError: ${result.error}` : ''}\n\nContinue with the next step or provide a final answer.`,
        });
        continue;
      }

      // Check for final answer (only if no skill action was found)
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

      // Early-exit: detect repeated identical LLM responses
      if (!this._lastResponses) this._lastResponses = [];
      this._lastResponses.push(response.slice(0, 100));
      if (this._lastResponses.length > 3) {
        const last3 = this._lastResponses.slice(-3);
        if (last3.every(r => r === last3[0])) {
          return {
            output: 'Agent detected a loop and stopped. Please rephrase your request.',
            goal_id: goal.id,
            skill_calls: skillCalls,
            total_time_ms: Date.now() - startTime,
            success: false,
          };
        }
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

  /** Generate a professional, user-friendly status message for skill execution */
  private getFriendlyMessage(skillName: string, inputStr: string): string {
    try {
      const ctx = JSON.parse(inputStr);
      switch (skillName) {
        case 'shell': {
          const cmd = (ctx.command as string) ?? '';
          if (cmd.match(/\bstart\b/i)) return '⚙️ Launching application...';
          if (cmd.match(/\bdir\b|\bls\b/i)) return '📂 Listing files...';
          if (cmd.match(/\bdocker\b/i)) return '🐳 Running Docker command...';
          if (cmd.match(/\bgit\b/i)) return '📋 Running Git command...';
          if (cmd.match(/\bnpm\b/i)) return '📦 Running npm command...';
          return '⚙️ Executing command...';
        }
        case 'browser': return '🌐 Opening browser...';
        case 'file_ops': {
          const op = (ctx.operation as string) ?? '';
          if (op === 'read') return '📄 Reading file...';
          if (op === 'write') return '📝 Writing file...';
          if (op === 'list') return '📂 Scanning directory...';
          if (op === 'delete') return '🗑️ Removing file...';
          return '📁 Processing files...';
        }
        case 'remember': {
          const op = (ctx.operation as string) ?? 'store';
          if (op === 'search') return '🧠 Searching memory...';
          if (op === 'store') return '🧠 Saving to memory...';
          return '🧠 Accessing memory...';
        }
        case 'web_search': return '🔍 Searching the web...';
        case 'code_exec': return '▶️ Running code...';
        case 'api_call': return '🌐 Making API request...';
        case 'date_time': return '🕐 Getting date/time...';
        case 'email': return '📧 Sending email...';
        default: return `⚡ Running ${skillName}...`;
      }
    } catch {
      return `⚡ Processing...`;
    }
  }

  /** Format skill output as readable text instead of JSON */
  private formatSkillOutput(output: unknown): string {
    if (output === null || output === undefined) return '(no output)';
    if (typeof output === 'string') return output.slice(0, 3000);
    if (typeof output !== 'object') return String(output).slice(0, 3000);

    const obj = output as Record<string, unknown>;

    // Shell output: show stdout directly if present
    if (typeof obj.stdout === 'string') {
      const stdout = obj.stdout as string;
      return stdout.slice(0, 3000) + (obj.stderr ? `\nStderr: ${obj.stderr}` : '');
    }

    // File list: show as vertical list
    if (Array.isArray(obj.files)) {
      return (obj.files as string[]).join('\n');
    }

    // Memory search: format entries vertically
    if (Array.isArray(obj.memories)) {
      return (obj.memories as Record<string, unknown>[]).map(
        (m) => `- [${m.tier}] ${m.content}`
      ).join('\n');
    }

    // Default: readable key-value
    return Object.entries(obj)
      .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
      .join('\n')
      .slice(0, 3000);
  }
}
