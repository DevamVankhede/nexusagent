import { describe, it, expect, vi } from 'vitest';

describe('DelegateSkill validation', () => {
  it('rejects empty tasks array', async () => {
    const { DelegateSkill } = await import('../../packages/skills/src/skills/delegate.js');
    const skill = new DelegateSkill({ emit: vi.fn() } as never, {} as never, {} as never);
    const r = skill.validate({ task: '', context: { tasks: [] }, config: {} as never });
    expect(r.valid).toBe(false);
  });

  it('rejects more than 8 tasks', async () => {
    const { DelegateSkill } = await import('../../packages/skills/src/skills/delegate.js');
    const skill = new DelegateSkill({ emit: vi.fn() } as never, {} as never, {} as never);
    const r = skill.validate({ task: '', context: { tasks: Array(9).fill('task') }, config: {} as never });
    expect(r.valid).toBe(false);
  });
});
