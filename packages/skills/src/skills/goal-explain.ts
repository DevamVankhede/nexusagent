/**
 * GoalExplainSkill — Explain a GoalDNA tree and its audit trail
 */

import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import type { GoalDNAEngine } from '@nexusagent/goaldna';
import { BaseSkill } from '../base-skill.js';

export class GoalExplainSkill extends BaseSkill {
  name = 'goal_explain';
  description = 'Explain a GoalDNA tree and its execution audit trail';
  private goalDNAEngine: GoalDNAEngine;

  constructor(masteryBus: EventEmitter, config: NexusConfig, goalDNAEngine: GoalDNAEngine) {
    super(masteryBus, config);
    this.goalDNAEngine = goalDNAEngine;
  }

  validate(input: SkillInput): ValidationResult {
    const goalId = input.context.goal_id as string | undefined;
    if (!goalId && (!input.task || input.task.trim().length === 0)) {
      return { valid: false, errors: ['Goal ID is required (pass as context.goal_id or in task)'] };
    }
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const goalId = (input.context.goal_id as string) ?? input.task.trim();
    const start = Date.now();

    try {
      const auditTrail = await this.goalDNAEngine.getAuditTrail(goalId);

      return {
        success: true,
        output: {
          goal_id: goalId,
          audit_trail: auditTrail,
        },
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    } catch (error: unknown) {
      const err = error as Error;
      return {
        success: false,
        output: null,
        error: `Failed to explain goal: ${err.message}`,
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    }
  }
}
