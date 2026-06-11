import { describe, it, expect, vi } from 'vitest';

describe('WebScrapeSkill', () => {
  it('validates that a URL is required', async () => {
    const { WebScrapeSkill } = await import('../../packages/skills/src/skills/web-scrape.js');
    const skill = new WebScrapeSkill({ emit: vi.fn() } as never, { provider: 'anthropic' } as never);
    const result = skill.validate({ task: '', context: {}, config: {} as never });
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('URL');
  });
});
