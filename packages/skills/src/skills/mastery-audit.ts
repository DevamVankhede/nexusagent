/**
 * MasteryAuditSkill — Inspect and audit skill mastery records
 */

import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import type { MasteryEngine } from '@nexusagent/mastery';
import { BaseSkill } from '../base-skill.js';

export class MasteryAuditSkill extends BaseSkill {
  name = 'mastery_audit';
  description = 'Inspect skill mastery records and confidence levels';
  private masteryEngine: MasteryEngine;

  constructor(masteryBus: EventEmitter, config: NexusConfig, masteryEngine: MasteryEngine) {
    super(masteryBus, config);
    this.masteryEngine = masteryEngine;
  }

  validate(_input: SkillInput): ValidationResult {
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const skillName = input.context.skill_name as string | undefined;
    const start = Date.now();

    if (skillName) {
      const record = await this.masteryEngine.getRecord(skillName);
      if (!record) {
        return {
          success: false, output: null, error: `Skill "${skillName}" not found`,
          duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString(),
        };
      }
      return {
        success: true,
        output: {
          record,
          active_version: record.instruction_versions.length,
          pending_review: record.pending_review,
        },
        duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString(),
      };
    }

    // Return all records sorted by confidence ascending (worst first)
    const records = await this.masteryEngine.getAllRecords();
    const sorted = Object.values(records).sort((a, b) => a.confidence - b.confidence);

    return {
      success: true,
      output: {
        skills: sorted.map((r) => ({
          name: r.name,
          confidence: r.confidence,
          streak: r.streak,
          success_count: r.success_count,
          failure_count: r.failure_count,
          versions: r.instruction_versions.length,
          pending_review: r.pending_review,
        })),
        total: sorted.length,
      },
      duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString(),
    };
  }
}
