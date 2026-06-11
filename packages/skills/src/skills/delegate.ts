/**
 * DelegateSkill — Spawn parallel sub-agent tasks and merge results
 */
import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig, ILLMClient } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class DelegateSkill extends BaseSkill {
  name = 'delegate';
  description = 'Spawn multiple parallel sub-tasks and merge their results. Input: { tasks: string[] }';
  private llmClient: ILLMClient;

  constructor(masteryBus: EventEmitter, config: NexusConfig, llmClient: ILLMClient) {
    super(masteryBus, config);
    this.llmClient = llmClient;
  }

  validate(input: SkillInput): ValidationResult {
    const tasks = input.context.tasks as string[] | undefined;
    if (!tasks || !Array.isArray(tasks) || tasks.length === 0)
      return { valid: false, errors: ['tasks array is required'] };
    if (tasks.length > 8)
      return { valid: false, errors: ['Maximum 8 parallel tasks allowed'] };
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const tasks = input.context.tasks as string[];
    const start = Date.now();

    const results = await Promise.allSettled(
      tasks.map(task =>
        this.llmClient.complete([
          { role: 'system', content: 'You are a focused sub-agent. Complete the given task concisely. Respond with just the result, no preamble.' },
          { role: 'user', content: task },
        ], { max_tokens: 1024, temperature: 0.3 })
      )
    );

    const outputs = results.map((r, i) => ({
      task: tasks[i],
      result: r.status === 'fulfilled' ? r.value : null,
      error: r.status === 'rejected' ? String(r.reason) : undefined,
      success: r.status === 'fulfilled',
    }));

    return {
      success: outputs.every(o => o.success),
      output: { tasks: outputs, completed: outputs.filter(o => o.success).length, total: tasks.length },
      duration_ms: Date.now() - start,
      skill_name: this.name,
      timestamp: new Date().toISOString(),
    };
  }
}
