/**
 * RememberSkill — Store and retrieve persistent memories
 */

import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import type { MemoryManager } from '@nexusagent/memory';
import { BaseSkill } from '../base-skill.js';

export class RememberSkill extends BaseSkill {
  name = 'remember';
  description = 'Store facts, preferences, and context in persistent memory across sessions';

  private memoryManager: MemoryManager;

  constructor(masteryBus: EventEmitter, config: NexusConfig, memoryManager: MemoryManager) {
    super(masteryBus, config);
    this.memoryManager = memoryManager;
  }

  validate(input: SkillInput): ValidationResult {
    const errors: string[] = [];
    const op = (input.context.operation as string) ?? 'store';
    const validOps = ['store', 'search', 'forget'];

    if (!validOps.includes(op)) {
      errors.push(`Unsupported operation: ${op}. Supported: ${validOps.join(', ')}`);
    }

    if (op === 'store' && !input.context.content) {
      errors.push('content is required for store operation');
    }

    if (op === 'search' && !input.context.query && !input.task) {
      errors.push('query is required for search operation');
    }

    if (op === 'forget' && !input.context.id) {
      errors.push('id is required for forget operation');
    }

    return { valid: errors.length === 0, errors };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const start = Date.now();
    const op = (input.context.operation as string) ?? 'store';

    switch (op) {
      case 'store': {
        const content = input.context.content as string;
        const tier = (input.context.tier as string) ?? 'semantic';
        const tags = (input.context.tags as string[]) ?? [];
        const source = (input.context.source as string) ?? 'chat';

        const validTiers = ['working', 'episodic', 'semantic'] as const;
        const validTier = validTiers.includes(tier as typeof validTiers[number])
          ? (tier as typeof validTiers[number])
          : 'semantic';

        const entry = await this.memoryManager.remember(content, validTier, tags, source);
        return {
          success: true,
          output: { message: `Remembered: "${content.slice(0, 100)}"`, id: entry.id, tier: validTier },
          duration_ms: Date.now() - start,
          skill_name: this.name,
          timestamp: new Date().toISOString(),
        };
      }

      case 'search': {
        const query = (input.context.query as string) ?? input.task;
        const results = await this.memoryManager.recall({ q: query, tier: 'all', limit: 10 });
        return {
          success: true,
          output: { found: results.total, memories: results.entries.map(e => ({ id: e.id, tier: e.tier, content: e.content.slice(0, 200), created: e.created_at })) },
          duration_ms: Date.now() - start,
          skill_name: this.name,
          timestamp: new Date().toISOString(),
        };
      }

      case 'forget': {
        const id = input.context.id as string;
        await this.memoryManager.forget(id);
        return {
          success: true,
          output: { message: `Forgot memory: ${id}` },
          duration_ms: Date.now() - start,
          skill_name: this.name,
          timestamp: new Date().toISOString(),
        };
      }

      default:
        return { success: false, output: null, error: `Unknown operation: ${op}`, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    }
  }
}
