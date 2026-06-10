/**
 * MasteryEngine — Main orchestrator for the self-improvement system
 */

import type { EventEmitter } from 'eventemitter3';
import type { ILLMClient, NexusConfig, SkillEvent, SkillRecord, MasteryReport } from '@nexusagent/core';
import { ConfidenceScorer } from './confidence-scorer.js';
import { ThresholdWatcher } from './threshold-watcher.js';
import { InstructionRewriter } from './instruction-rewriter.js';
import { MasteryStore } from './mastery-store.js';
import { ReportGenerator } from './report-generator.js';
import { createRecord } from './skill-record.js';

export class MasteryEngine {
  private store: MasteryStore;
  private scorer: ConfidenceScorer;
  private watcher: ThresholdWatcher;
  private rewriter: InstructionRewriter;
  private reportGenerator: ReportGenerator;
  private bus: EventEmitter;

  /**
   * @param store - MasteryStore instance
   * @param scorer - ConfidenceScorer instance
   * @param watcher - ThresholdWatcher instance
   * @param rewriter - InstructionRewriter instance
   * @param reportGenerator - ReportGenerator instance
   * @param bus - Event emitter for mastery events
   */
  constructor(
    store: MasteryStore,
    scorer: ConfidenceScorer,
    watcher: ThresholdWatcher,
    rewriter: InstructionRewriter,
    reportGenerator: ReportGenerator,
    bus: EventEmitter,
  ) {
    this.store = store;
    this.scorer = scorer;
    this.watcher = watcher;
    this.rewriter = rewriter;
    this.reportGenerator = reportGenerator;
    this.bus = bus;

    // Listen for skill results
    this.bus.on('skill:result', (event: SkillEvent) => {
      this.recordResult(event).catch((err: unknown) => {
        console.error('MasteryEngine: Error recording result:', err);
      });
    });

    // Listen for rewrite requests
    this.bus.on('mastery:rewrite-needed', (record: SkillRecord) => {
      this.handleRewrite(record).catch((err: unknown) => {
        console.error('MasteryEngine: Error handling rewrite:', err);
      });
    });
  }

  /**
   * Factory method to create a MasteryEngine with default components
   * @param llmClient - LLM client for instruction rewriting
   * @param bus - Event emitter
   * @param config - NexusConfig
   * @returns Configured MasteryEngine
   */
  static create(llmClient: ILLMClient, bus: EventEmitter, config: NexusConfig): MasteryEngine {
    const store = new MasteryStore();
    const scorer = new ConfidenceScorer();
    const watcher = new ThresholdWatcher(bus, config.masteryThreshold);
    const rewriter = new InstructionRewriter(llmClient);
    const reportGen = new ReportGenerator();

    return new MasteryEngine(store, scorer, watcher, rewriter, reportGen, bus);
  }

  /**
   * Record a skill execution result — updates confidence and triggers watchers
   * @param event - The skill execution event
   */
  async recordResult(event: SkillEvent): Promise<void> {
    let record = await this.store.getRecord(event.skill_name);
    if (!record) {
      record = createRecord(event.skill_name, '', 'Default instruction');
    }

    const { confidence, streak } = event.success
      ? this.scorer.recordSuccess(record.confidence, record.streak)
      : this.scorer.recordFailure(record.confidence, record.streak);

    record.confidence = confidence;
    record.streak = streak;

    if (event.success) {
      record.success_count += 1;
      record.last_success = event.timestamp;
    } else {
      record.failure_count += 1;
      record.last_failure = event.error ?? event.timestamp;
    }

    this.watcher.check(record);
    await this.store.upsertRecord(record);
  }

  /**
   * Convenience method to record a failure directly
   * @param skillName - Name of the skill
   * @param error - Error message
   */
  async recordFailure(skillName: string, error: string): Promise<void> {
    await this.recordResult({
      skill_name: skillName,
      success: false,
      duration_ms: 0,
      error,
      timestamp: new Date().toISOString(),
      task_id: 'manual',
    });
  }

  /**
   * Get a skill record by name
   * @param skillName - The skill name
   * @returns The skill record
   */
  async getRecord(skillName: string): Promise<SkillRecord | undefined> {
    return this.store.getRecord(skillName);
  }

  /**
   * Get all skill records
   * @returns Record of skill name to SkillRecord
   */
  async getAllRecords(): Promise<Record<string, SkillRecord>> {
    return this.store.load();
  }

  /**
   * Manually override a skill's confidence score
   * @param skillName - The skill name
   * @param score - New confidence score (0-100)
   */
  async setConfidence(skillName: string, score: number): Promise<void> {
    let record = await this.store.getRecord(skillName);
    if (!record) {
      record = createRecord(skillName, '', 'Default instruction');
    }
    record.confidence = Math.max(0, Math.min(100, score));
    await this.store.upsertRecord(record);
  }

  /**
   * Generate a mastery report
   * @param periodDays - Number of days to cover
   * @returns MasteryReport
   */
  async generateReport(periodDays?: number): Promise<MasteryReport> {
    return this.reportGenerator.generate(this.store, periodDays);
  }

  /**
   * Handle an automatic instruction rewrite
   * @param record - The skill record needing rewrite
   */
  private async handleRewrite(record: SkillRecord): Promise<void> {
    const failureReasons: string[] = [];
    if (record.last_failure) {
      failureReasons.push(record.last_failure);
    }

    const newVersion = await this.rewriter.rewrite(record, failureReasons);
    record.instruction_versions.push(newVersion);
    record.pending_review = false;
    await this.store.upsertRecord(record);

    this.bus.emit('mastery:rewrite-complete', {
      skill_name: record.name,
      new_version: newVersion.version,
    });
  }
}
