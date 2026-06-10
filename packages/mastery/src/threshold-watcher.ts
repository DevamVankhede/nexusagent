/**
 * ThresholdWatcher — Detects when skill confidence drops below threshold
 */

import type { EventEmitter } from 'eventemitter3';
import type { SkillRecord } from '@nexusagent/core';

export class ThresholdWatcher {
  private bus: EventEmitter;
  private threshold: number;

  /**
   * @param bus - Event emitter for mastery events
   * @param threshold - Minimum confidence threshold
   */
  constructor(bus: EventEmitter, threshold: number) {
    this.bus = bus;
    this.threshold = threshold;
  }

  /**
   * Check if a skill's confidence is below threshold
   * @param record - The skill record to check
   */
  check(record: SkillRecord): void {
    if (record.confidence < this.threshold && !record.pending_review) {
      record.pending_review = true;
      this.bus.emit('mastery:rewrite-needed', record);
    }
  }
}
