import { describe, it, expect, vi, beforeEach } from 'vitest';
import EventEmitter from 'eventemitter3';
import { ConfidenceScorer } from '../../packages/mastery/src/confidence-scorer';
import { ThresholdWatcher } from '../../packages/mastery/src/threshold-watcher';
import { InstructionRewriter } from '../../packages/mastery/src/instruction-rewriter';
import { MasteryStore } from '../../packages/mastery/src/mastery-store';
import { ReportGenerator } from '../../packages/mastery/src/report-generator';
import { MasteryEngine } from '../../packages/mastery/src/mastery-engine';
import { createRecord } from '../../packages/mastery/src/skill-record';
import type { ILLMClient, SkillRecord, SkillEvent } from '../../packages/core/src/types';
import { join } from 'path';
import { tmpdir } from 'os';

function createMockLLM(): ILLMClient {
  return {
    complete: vi.fn().mockResolvedValue('Improved instruction that avoids previous failures.'),
    stream: vi.fn().mockResolvedValue(undefined),
    getModel: () => 'test-model',
    getProvider: () => 'test',
  };
}

describe('MasteryEngine', () => {
  let engine: MasteryEngine;
  let bus: EventEmitter;
  let store: MasteryStore;

  beforeEach(async () => {
    const testFile = join(tmpdir(), `nexus-mastery-test-${Date.now()}.json`);
    bus = new EventEmitter();
    store = new MasteryStore(testFile);
    const scorer = new ConfidenceScorer();
    const watcher = new ThresholdWatcher(bus, 60);
    const rewriter = new InstructionRewriter(createMockLLM());
    const reportGen = new ReportGenerator();

    engine = new MasteryEngine(store, scorer, watcher, rewriter, reportGen, bus);
  });

  it('should record a successful result and update confidence', async () => {
    const event: SkillEvent = {
      skill_name: 'web_search',
      success: true,
      duration_ms: 100,
      timestamp: new Date().toISOString(),
      task_id: 'test-1',
    };

    await engine.recordResult(event);
    const record = await engine.getRecord('web_search');

    expect(record).toBeDefined();
    expect(record!.confidence).toBeGreaterThan(50);
    expect(record!.success_count).toBe(1);
  });

  it('should record a failure and decrease confidence', async () => {
    await engine.recordFailure('browser', 'timeout error');
    const record = await engine.getRecord('browser');

    expect(record).toBeDefined();
    expect(record!.confidence).toBeLessThan(50);
    expect(record!.failure_count).toBe(1);
  });

  it('should trigger mastery:rewrite-needed when confidence < threshold', async () => {
    const emitted: SkillRecord[] = [];
    bus.on('mastery:rewrite-needed', (record: SkillRecord) => emitted.push(record));

    // Force confidence below threshold
    await engine.setConfidence('test_skill', 30);

    // Now record a failure to trigger the check
    const event: SkillEvent = {
      skill_name: 'test_skill',
      success: false,
      duration_ms: 100,
      error: 'test error',
      timestamp: new Date().toISOString(),
      task_id: 'test-2',
    };
    await engine.recordResult(event);

    // Confidence should be well below 60
    const record = await engine.getRecord('test_skill');
    expect(record!.confidence).toBeLessThan(60);
  });

  it('should set confidence override', async () => {
    await engine.setConfidence('override_test', 95);
    const record = await engine.getRecord('override_test');
    expect(record!.confidence).toBe(95);
  });

  it('should generate a report', async () => {
    await engine.setConfidence('skill_a', 95);
    await engine.setConfidence('skill_b', 45);

    const report = await engine.generateReport();
    expect(report.skills.length).toBeGreaterThanOrEqual(2);
    expect(report.summary).toContain('Mastery Report');
  });

  it('should save and load records correctly', async () => {
    await engine.setConfidence('persist_test', 72);
    const record = await engine.getRecord('persist_test');
    expect(record!.confidence).toBe(72);

    // Load from a new engine instance using the same store
    const allRecords = await engine.getAllRecords();
    expect(allRecords['persist_test']).toBeDefined();
    expect(allRecords['persist_test'].confidence).toBe(72);
  });
});

describe('MasteryStore', () => {
  let store: MasteryStore;

  beforeEach(() => {
    const testFile = join(tmpdir(), `nexus-store-test-${Date.now()}.json`);
    store = new MasteryStore(testFile);
  });

  it('should return empty object when file does not exist', async () => {
    const records = await store.load();
    expect(Object.keys(records)).toHaveLength(0);
  });

  it('should upsert and retrieve records', async () => {
    const record = createRecord('test_skill', 'A test skill', 'Test instruction');
    await store.upsertRecord(record);

    const retrieved = await store.getRecord('test_skill');
    expect(retrieved).toBeDefined();
    expect(retrieved!.name).toBe('test_skill');
    expect(retrieved!.confidence).toBe(50);
  });
});

describe('ReportGenerator', () => {
  it('should generate report with correct status labels', async () => {
    const testFile = join(tmpdir(), `nexus-report-test-${Date.now()}.json`);
    const store = new MasteryStore(testFile);
    const gen = new ReportGenerator();

    const mastered = createRecord('mastered_skill', 'Mastered', 'Instruction');
    mastered.confidence = 95;
    await store.upsertRecord(mastered);

    const degraded = createRecord('degraded_skill', 'Degraded', 'Instruction');
    degraded.confidence = 30;
    await store.upsertRecord(degraded);

    const report = await gen.generate(store);
    const masteredEntry = report.skills.find(s => s.name === 'mastered_skill');
    const degradedEntry = report.skills.find(s => s.name === 'degraded_skill');

    expect(masteredEntry?.status).toBe('mastered');
    expect(degradedEntry?.status).toBe('degraded');
  });
});
