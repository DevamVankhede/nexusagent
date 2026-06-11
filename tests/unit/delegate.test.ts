/**
 * Tests for Upgrade #6 — new DelegateSkill (parallel sub-tasks)
 *
 * Place at: tests/unit/delegate.test.ts
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'eventemitter3';
import { DelegateSkill } from '../../packages/skills/src/skills/delegate';
import type { ILLMClient, NexusConfig, SkillInput, LLMMessage, LLMOptions } from '../../packages/core/src/types';

function makeInput(tasks: unknown): SkillInput {
  return {
    task: '',
    context: { tasks },
    config: { provider: 'anthropic' } as NexusConfig,
  };
}

class StubLLM implements ILLMClient {
  constructor(private impl: (messages: LLMMessage[], options?: LLMOptions) => Promise<string>) {}
  async complete(messages: LLMMessage[], options?: LLMOptions): Promise<string> {
    return this.impl(messages, options);
  }
  async stream(): Promise<void> { throw new Error('not implemented'); }
  getModel(): string { return 'stub'; }
  getProvider(): string { return 'stub'; }
}

describe('DelegateSkill', () => {
  let bus: EventEmitter;

  beforeEach(() => {
    bus = new EventEmitter();
  });

  describe('validate()', () => {
    it('rejects when tasks is missing', () => {
      const llm = new StubLLM(async () => 'ok');
      const skill = new DelegateSkill(bus, {} as NexusConfig, llm);
      const result = skill.validate({ task: '', context: {}, config: {} as NexusConfig });
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toMatch(/tasks/i);
    });

    it('rejects when tasks is an empty array', () => {
      const llm = new StubLLM(async () => 'ok');
      const skill = new DelegateSkill(bus, {} as NexusConfig, llm);
      const result = skill.validate(makeInput([]));
      expect(result.valid).toBe(false);
    });

    it('rejects when tasks is not an array', () => {
      const llm = new StubLLM(async () => 'ok');
      const skill = new DelegateSkill(bus, {} as NexusConfig, llm);
      const result = skill.validate(makeInput('not-an-array'));
      expect(result.valid).toBe(false);
    });

    it('rejects more than 8 tasks', () => {
      const llm = new StubLLM(async () => 'ok');
      const skill = new DelegateSkill(bus, {} as NexusConfig, llm);
      const result = skill.validate(makeInput(Array.from({ length: 9 }, (_, i) => `task ${i}`)));
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toMatch(/8/);
    });

    it('accepts exactly 8 tasks', () => {
      const llm = new StubLLM(async () => 'ok');
      const skill = new DelegateSkill(bus, {} as NexusConfig, llm);
      const result = skill.validate(makeInput(Array.from({ length: 8 }, (_, i) => `task ${i}`)));
      expect(result.valid).toBe(true);
    });

    it('accepts a single task', () => {
      const llm = new StubLLM(async () => 'ok');
      const skill = new DelegateSkill(bus, {} as NexusConfig, llm);
      const result = skill.validate(makeInput(['just one task']));
      expect(result.valid).toBe(true);
    });
  });

  describe('executeInternal()', () => {
    it('runs all tasks in parallel and returns a result for each', async () => {
      const callOrder: string[] = [];
      const llm = new StubLLM(async (messages) => {
        const userMsg = messages.find(m => m.role === 'user')?.content ?? '';
        callOrder.push(userMsg);
        return `Result for: ${userMsg}`;
      });

      const skill = new DelegateSkill(bus, {} as NexusConfig, llm);
      const tasks = ['Research A', 'Research B', 'Research C'];
      const result = await skill.execute(makeInput(tasks));

      expect(result.success).toBe(true);
      const output = result.output as { tasks: { task: string; result: string | null; success: boolean }[]; completed: number; total: number };
      expect(output.total).toBe(3);
      expect(output.completed).toBe(3);
      expect(output.tasks).toHaveLength(3);
      for (let i = 0; i < tasks.length; i++) {
        expect(output.tasks[i].task).toBe(tasks[i]);
        expect(output.tasks[i].success).toBe(true);
        expect(output.tasks[i].result).toContain(tasks[i]);
      }
      // All three should have been dispatched (order not guaranteed, but all present)
      expect(callOrder.sort()).toEqual([...tasks].sort());
    });

    it('marks success:false overall when any sub-task rejects, but still returns partial results', async () => {
      let call = 0;
      const llm = new StubLLM(async () => {
        call++;
        if (call === 2) throw new Error('sub-agent failed');
        return 'ok result';
      });

      const skill = new DelegateSkill(bus, {} as NexusConfig, llm);
      const result = await skill.execute(makeInput(['task 1', 'task 2', 'task 3']));

      const output = result.output as { tasks: { success: boolean; error?: string }[]; completed: number; total: number };
      expect(output.total).toBe(3);
      expect(output.completed).toBe(2);
      expect(output.tasks.some(t => t.success === false)).toBe(true);
      expect(output.tasks.find(t => !t.success)?.error).toContain('sub-agent failed');
      expect(result.success).toBe(false);
    });

    it('uses low temperature and bounded max_tokens for sub-agent calls', async () => {
      let capturedOptions: LLMOptions | undefined;
      const llm = new StubLLM(async (_messages, options) => {
        capturedOptions = options;
        return 'ok';
      });

      const skill = new DelegateSkill(bus, {} as NexusConfig, llm);
      await skill.execute(makeInput(['single task']));

      expect(capturedOptions?.temperature).toBeLessThanOrEqual(0.5);
      expect(capturedOptions?.max_tokens).toBeGreaterThan(0);
    });

    it('gives each sub-agent a focused system prompt distinct from the user task', async () => {
      let systemMsg = '';
      const llm = new StubLLM(async (messages) => {
        systemMsg = messages.find(m => m.role === 'system')?.content ?? '';
        return 'ok';
      });

      const skill = new DelegateSkill(bus, {} as NexusConfig, llm);
      await skill.execute(makeInput(['do a thing']));

      expect(systemMsg.toLowerCase()).toMatch(/sub-agent|focused/);
    });
  });
});
