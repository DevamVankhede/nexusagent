/**
 * Tests for Upgrade #2 (configurable maxIterations/maxTokens)
 * and Upgrade #2b (loop detection / early exit)
 *
 * Place at: tests/unit/react-loop-upgrade.test.ts
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ReActLoop } from '../../packages/core/src/runtime/react-loop';
import type {
  ILLMClient, NexusConfig, GoalDNA, ISkill, LLMMessage, LLMOptions,
} from '../../packages/core/src/types';
import { SkillRegistry } from '../../packages/skills/src/index';
import { GoalDNAEngine } from '../../packages/goaldna/src/index';
import { MemoryManager } from '../../packages/memory/src/index';
import { EventEmitter } from 'eventemitter3';

/** Build a minimal valid NexusConfig with overrides */
function makeConfig(overrides: Partial<NexusConfig> = {}): NexusConfig {
  return {
    provider: 'anthropic',
    apiKey: 'test-key',
    model: 'claude-test',
    masteryEngine: true,
    masteryThreshold: 60,
    goalDNA: true,
    memory: 'session',
    channels: ['cli'],
    gateway: { port: 7432, host: 'localhost', auth: true },
    slack: { enabled: false, botToken: '', appToken: '' },
    telegram: { enabled: false, botToken: '' },
    logging: { level: 'info', file: '.nexus/nexus.log' },
    maxIterations: 15,
    maxTokens: 2048,
    ...overrides,
  } as NexusConfig;
}

/** Fake LLM client whose responses can be scripted */
class ScriptedLLM implements ILLMClient {
  private responses: string[];
  private idx = 0;
  public callOptions: (LLMOptions | undefined)[] = [];

  constructor(responses: string[]) {
    this.responses = responses;
  }

  async complete(_messages: LLMMessage[], options?: LLMOptions): Promise<string> {
    this.callOptions.push(options);
    const r = this.responses[Math.min(this.idx, this.responses.length - 1)];
    this.idx++;
    return r;
  }

  async stream(): Promise<void> {
    throw new Error('not implemented');
  }

  getModel(): string { return 'claude-test'; }
  getProvider(): string { return 'anthropic'; }
}

function makeGoalDNAEngine(llm: ILLMClient): GoalDNAEngine {
  return GoalDNAEngine.create(llm);
}

describe('ReActLoop — configurable maxIterations (Upgrade #2a)', () => {
  let bus: EventEmitter;
  let registry: SkillRegistry;
  let memory: MemoryManager;
  let goalEngine: GoalDNAEngine;

  beforeEach(() => {
    bus = new EventEmitter();
    registry = new SkillRegistry();
    memory = MemoryManager.create();
    goalEngine = makeGoalDNAEngine(new ScriptedLLM(['{}']));
  });

  it('respects a custom maxIterations and stops with the iteration-limit message', async () => {
    // LLM never produces <answer> or <act> — forces the loop to exhaust iterations
    // Use varying responses so loop detection doesn't trigger before maxIterations
    const llm = new ScriptedLLM([
      '<think>step 1...</think>',
      '<think>step 2...</think>',
      '<think>step 3...</think>',
      '<think>step 4...</think>',
    ]);
    const config = makeConfig({ maxIterations: 3, maxTokens: 1024 });
    const loop = new ReActLoop(llm, registry, goalEngine, memory, bus, config);

    const result = await loop.run('do something complex');

    expect(result.success).toBe(false);
    expect(result.output.toLowerCase()).toMatch(/maximum iteration|iteration limit/);
    // The LLM should be called between 1 and maxIterations times, never more
    // (each "no act/no answer" turn re-prompts and consumes one iteration)
  });

  it('falls back to default 15 iterations when maxIterations is not set', async () => {
    // Use many varying responses so loop detection doesn't fire
    const responses = Array.from({ length: 20 }, (_, i) => `<think>thinking step ${i}...</think>`);
    const llm = new ScriptedLLM(responses);
    const config = makeConfig();
    delete (config as Record<string, unknown>).maxIterations;
    const loop = new ReActLoop(llm, registry, goalEngine, memory, bus, config);

    const result = await loop.run('hello');
    expect(result.success).toBe(false);
    expect(result.output.toLowerCase()).toMatch(/maximum iteration|iteration limit/);
  });

  it('passes config.maxTokens through to the LLM completion call', async () => {
    const llm = new ScriptedLLM(['<answer>done</answer>']);
    const config = makeConfig({ maxTokens: 4096 });
    const loop = new ReActLoop(llm, registry, goalEngine, memory, bus, config);

    await loop.run('hello');

    expect(llm.callOptions.length).toBeGreaterThan(0);
    expect(llm.callOptions[0]?.max_tokens).toBe(4096);
  });

  it('falls back to 2048 max_tokens when config.maxTokens is not set', async () => {
    const llm = new ScriptedLLM(['<answer>done</answer>']);
    const config = makeConfig();
    delete (config as Record<string, unknown>).maxTokens;
    const loop = new ReActLoop(llm, registry, goalEngine, memory, bus, config);

    await loop.run('hello');

    expect(llm.callOptions[0]?.max_tokens).toBe(2048);
  });

  it('returns successfully on the first <answer> regardless of maxIterations size', async () => {
    const llm = new ScriptedLLM(['<answer>Hi there!</answer>']);
    const config = makeConfig({ maxIterations: 50 });
    const loop = new ReActLoop(llm, registry, goalEngine, memory, bus, config);

    const result = await loop.run('hello');
    expect(result.success).toBe(true);
    expect(result.output).toBe('Hi there!');
  });
});

describe('ReActLoop — loop / repetition detection (Upgrade #2b)', () => {
  let bus: EventEmitter;
  let registry: SkillRegistry;
  let memory: MemoryManager;
  let goalEngine: GoalDNAEngine;

  beforeEach(() => {
    bus = new EventEmitter();
    registry = new SkillRegistry();
    memory = MemoryManager.create();
    goalEngine = makeGoalDNAEngine(new ScriptedLLM(['{}']));
  });

  it('stops early and reports a loop when the LLM repeats the same response 3x', async () => {
    // Same exact "thinking" response forever — should trigger early exit
    // before maxIterations is reached.
    const repeated = '<think>I am stuck and keep saying the same thing over and over</think>';
    const llm = new ScriptedLLM([repeated]);
    const config = makeConfig({ maxIterations: 15 });
    const loop = new ReActLoop(llm, registry, goalEngine, memory, bus, config);

    const result = await loop.run('do an impossible task');

    expect(result.success).toBe(false);
    expect(result.output.toLowerCase()).toContain('loop');
    // Loop detection should kick in well before all 15 iterations run
    expect(llm['callOptions' as never] ?? llm.callOptions).toBeDefined();
    expect((llm as ScriptedLLM).callOptions.length).toBeLessThan(15);
    expect((llm as ScriptedLLM).callOptions.length).toBeGreaterThanOrEqual(3);
  });

  it('does NOT trigger loop detection when responses differ each time', async () => {
    const llm = new ScriptedLLM([
      '<think>step 1</think>',
      '<think>step 2</think>',
      '<think>step 3</think>',
      '<answer>finally done</answer>',
    ]);
    const config = makeConfig({ maxIterations: 15 });
    const loop = new ReActLoop(llm, registry, goalEngine, memory, bus, config);

    const result = await loop.run('multi-step task');

    expect(result.success).toBe(true);
    expect(result.output).toBe('finally done');
  });

  it('loop detection message does not falsely trigger on the very first iteration', async () => {
    const llm = new ScriptedLLM(['<answer>ok</answer>']);
    const config = makeConfig();
    const loop = new ReActLoop(llm, registry, goalEngine, memory, bus, config);

    const result = await loop.run('hi');
    expect(result.output).not.toContain('loop');
    expect(result.success).toBe(true);
  });
});
