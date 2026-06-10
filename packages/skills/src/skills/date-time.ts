/**
 * DateTimeSkill — Date and time operations
 */

import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

const SUPPORTED_OPS = ['now', 'parse', 'diff', 'format'];

export class DateTimeSkill extends BaseSkill {
  name = 'date_time';
  description = 'Date and time operations: now, parse, diff, format';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    const op = (input.context.operation as string) ?? 'now';
    if (!SUPPORTED_OPS.includes(op)) {
      return { valid: false, errors: [`Unsupported operation: ${op}. Supported: ${SUPPORTED_OPS.join(', ')}`] };
    }
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const op = (input.context.operation as string) ?? 'now';
    const start = Date.now();

    switch (op) {
      case 'now': {
        const now = new Date();
        const timezone = (input.context.timezone as string) ?? 'UTC';
        const formatted = new Intl.DateTimeFormat('en-US', {
          timeZone: timezone,
          dateStyle: 'full',
          timeStyle: 'long',
        }).format(now);

        return {
          success: true,
          output: {
            iso: now.toISOString(),
            unix: Math.floor(now.getTime() / 1000),
            formatted,
            timezone,
          },
          duration_ms: Date.now() - start,
          skill_name: this.name,
          timestamp: new Date().toISOString(),
        };
      }

      case 'parse': {
        const dateStr = (input.context.date as string) ?? input.task;
        const parsed = new Date(dateStr);

        if (isNaN(parsed.getTime())) {
          return {
            success: false, output: null, error: `Cannot parse date: ${dateStr}`,
            duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString(),
          };
        }

        return {
          success: true,
          output: {
            iso: parsed.toISOString(),
            unix: Math.floor(parsed.getTime() / 1000),
            day_of_week: parsed.toLocaleDateString('en-US', { weekday: 'long' }),
            year: parsed.getFullYear(),
            month: parsed.getMonth() + 1,
            day: parsed.getDate(),
          },
          duration_ms: Date.now() - start,
          skill_name: this.name,
          timestamp: new Date().toISOString(),
        };
      }

      case 'diff': {
        const date1 = new Date(input.context.date1 as string);
        const date2 = new Date(input.context.date2 as string);

        if (isNaN(date1.getTime()) || isNaN(date2.getTime())) {
          return {
            success: false, output: null, error: 'Invalid date(s) provided',
            duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString(),
          };
        }

        const diffMs = Math.abs(date2.getTime() - date1.getTime());
        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        const diffHours = Math.floor(diffMs / (1000 * 60 * 60));

        return {
          success: true,
          output: { diff_ms: diffMs, diff_days: diffDays, diff_hours: diffHours },
          duration_ms: Date.now() - start,
          skill_name: this.name,
          timestamp: new Date().toISOString(),
        };
      }

      case 'format': {
        const dateStr = (input.context.date as string) ?? new Date().toISOString();
        const locale = (input.context.locale as string) ?? 'en-US';
        const parsed = new Date(dateStr);

        if (isNaN(parsed.getTime())) {
          return {
            success: false, output: null, error: `Cannot parse date: ${dateStr}`,
            duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString(),
          };
        }

        return {
          success: true,
          output: {
            short: new Intl.DateTimeFormat(locale, { dateStyle: 'short' }).format(parsed),
            medium: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(parsed),
            long: new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(parsed),
            full: new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'long' }).format(parsed),
          },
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
