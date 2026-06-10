/**
 * BaseSkill — Abstract base class for all NexusAgent skills
 */

import type { EventEmitter } from 'eventemitter3';
import { v4 as uuidv4 } from 'uuid';
import type { ISkill, SkillInput, SkillResult, ValidationResult, SkillEvent, NexusConfig } from '@nexusagent/core';

export abstract class BaseSkill implements ISkill {
  abstract name: string;
  abstract description: string;
  version = '1.0.0';
  protected masteryBus: EventEmitter;
  protected config: NexusConfig;

  /**
   * @param masteryBus - Event emitter for skill result events
   * @param config - NexusConfig
   */
  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    this.masteryBus = masteryBus;
    this.config = config;
  }

  /**
   * Subclasses implement their core logic here
   * @param input - Skill input
   * @returns Skill result
   */
  abstract executeInternal(input: SkillInput): Promise<SkillResult>;

  /**
   * Validate the input before execution
   * @param input - Skill input
   * @returns Validation result
   */
  abstract validate(input: SkillInput): ValidationResult;

  /**
   * Execute the skill with automatic event emission
   * @param input - Skill input
   * @returns Skill result
   */
  async execute(input: SkillInput): Promise<SkillResult> {
    const start = Date.now();
    const validation = this.validate(input);

    if (!validation.valid) {
      const result: SkillResult = {
        success: false,
        output: null,
        error: validation.errors.join(', '),
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
      this.emitEvent(result);
      return result;
    }

    try {
      const result = await this.executeInternal(input);
      result.duration_ms = Date.now() - start;
      result.skill_name = this.name;
      result.timestamp = new Date().toISOString();
      this.emitEvent(result);
      return result;
    } catch (error: unknown) {
      const err = error as Error;
      const result: SkillResult = {
        success: false,
        output: null,
        error: err.message,
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
      this.emitEvent(result);
      return result;
    }
  }

  /**
   * Emit a skill result event to the mastery bus
   * @param result - The skill result to emit
   */
  private emitEvent(result: SkillResult): void {
    const event: SkillEvent = {
      skill_name: result.skill_name,
      success: result.success,
      duration_ms: result.duration_ms,
      error: result.error,
      timestamp: result.timestamp,
      task_id: uuidv4(),
    };
    this.masteryBus.emit('skill:result', event);
  }
}
