/**
 * MemoryRecallSkill — Search and retrieve memories
 */

import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import type { MemoryManager } from '@nexusagent/memory';
import { BaseSkill } from '../base-skill.js';

export class MemoryRecallSkill extends BaseSkill {
  name = 'memory_recall';
  description = 'Search and retrieve memories from all tiers';
  private memoryManager: MemoryManager;

  constructor(masteryBus: EventEmitter, config: NexusConfig, memoryManager: MemoryManager) {
    super(masteryBus, config);
    this.memoryManager = memoryManager;
  }

  validate(input: SkillInput): ValidationResult {
    if (!input.task || input.task.trim().length === 0) {
      return { valid: false, errors: ['Search query cannot be empty'] };
    }
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const tier = (input.context.tier as 'working' | 'episodic' | 'semantic' | 'all') ?? 'all';
    const limit = (input.context.limit as number) ?? 10;

    const result = await this.memoryManager.recall({
      q: input.task,
      tier,
      limit,
    });

    return {
      success: true,
      output: {
        entries: result.entries,
        total: result.total,
        tier,
      },
      duration_ms: 0,
      skill_name: this.name,
      timestamp: new Date().toISOString(),
    };
  }
}
