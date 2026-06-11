/**
 * Tests for Upgrade #4 — WebSearchSkill multi-backend (Brave / SerpAPI / DuckDuckGo)
 *
 * Place at: tests/unit/web-search-upgrade.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'eventemitter3';
import { WebSearchSkill } from '../../packages/skills/src/skills/web-search';
import type { NexusConfig, SkillInput } from '../../packages/core/src/types';

function makeInput(task: string, configOverrides: Record<string, unknown> = {}): SkillInput {
  return {
    task,
    context: {},
    config: { provider: 'anthropic', ...configOverrides } as unknown as NexusConfig,
  };
}

describe('WebSearchSkill — multi-backend fallback chain', () => {
  let bus: EventEmitter;
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    bus = new EventEmitter();
    delete process.env.BRAVE_SEARCH_API_KEY;
    delete process.env.SERP_API_KEY;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('rejects an empty query at validation time', () => {
    const skill = new WebSearchSkill(bus, {} as NexusConfig);
    const result = skill.validate(makeInput('   '));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/empty/i);
  });

  it('uses Brave Search when BRAVE_SEARCH_API_KEY is set and returns source "brave"', async () => {
    process.env.BRAVE_SEARCH_API_KEY = 'brave-test-key';

    global.fetch = vi.fn(async (url: string | URL) => {
      expect(String(url)).toContain('api.search.brave.com');
      return {
        json: async () => ({
          web: {
            results: [
              { title: 'Brave Result 1', url: 'https://example.com/1', description: 'snippet 1' },
              { title: 'Brave Result 2', url: 'https://example.com/2', description: 'snippet 2' },
            ],
          },
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const skill = new WebSearchSkill(bus, {} as NexusConfig);
    const result = await skill.execute(makeInput('typescript best practices'));

    expect(result.success).toBe(true);
    const output = result.output as { results: unknown[]; source: string };
    expect(output.source).toBe('brave');
    expect(output.results).toHaveLength(2);
    expect((output.results[0] as { title: string }).title).toBe('Brave Result 1');
  });

  it('falls back to SerpAPI when Brave key is absent but SERP_API_KEY is set', async () => {
    process.env.SERP_API_KEY = 'serp-test-key';

    global.fetch = vi.fn(async (url: string | URL) => {
      expect(String(url)).toContain('serpapi.com');
      return {
        json: async () => ({
          organic_results: [
            { title: 'Serp Result', link: 'https://example.com/serp', snippet: 'serp snippet' },
          ],
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const skill = new WebSearchSkill(bus, {} as NexusConfig);
    const result = await skill.execute(makeInput('rust vs go'));

    expect(result.success).toBe(true);
    const output = result.output as { results: unknown[]; source: string };
    expect(output.source).toBe('serp');
    expect(output.results).toHaveLength(1);
  });

  it('falls back to DuckDuckGo when no API keys are configured', async () => {
    global.fetch = vi.fn(async (url: string | URL) => {
      expect(String(url)).toContain('duckduckgo.com');
      return {
        json: async () => ({
          AbstractText: 'A short abstract about the topic',
          Heading: 'Topic Heading',
          AbstractURL: 'https://duckduckgo.com/topic',
          RelatedTopics: [
            { Text: 'Related thing one', FirstURL: 'https://duckduckgo.com/related1' },
          ],
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const skill = new WebSearchSkill(bus, {} as NexusConfig);
    const result = await skill.execute(makeInput('what is nodejs'));

    expect(result.success).toBe(true);
    const output = result.output as { results: unknown[]; source: string };
    expect(output.source).toBe('duckduckgo');
    expect(output.results.length).toBeGreaterThan(0);
  });

  it('falls through to DuckDuckGo if Brave Search throws/fails', async () => {
    process.env.BRAVE_SEARCH_API_KEY = 'brave-test-key';

    let callCount = 0;
    global.fetch = vi.fn(async (url: string | URL) => {
      callCount++;
      if (String(url).includes('brave')) {
        throw new Error('network error');
      }
      return {
        json: async () => ({
          AbstractText: 'fallback abstract',
          Heading: 'Fallback',
          AbstractURL: 'https://duckduckgo.com/fallback',
          RelatedTopics: [],
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const skill = new WebSearchSkill(bus, {} as NexusConfig);
    const result = await skill.execute(makeInput('fallback test'));

    expect(result.success).toBe(true);
    const output = result.output as { source: string };
    expect(output.source).toBe('duckduckgo');
    expect(callCount).toBe(2); // brave attempt + duckduckgo fallback
  });

  it('returns success:false with an error when every backend fails', async () => {
    global.fetch = vi.fn(async () => {
      throw new Error('all networks down');
    }) as unknown as typeof fetch;

    const skill = new WebSearchSkill(bus, {} as NexusConfig);
    const result = await skill.execute(makeInput('anything'));

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/failed/i);
  });

  it('reads braveApiKey / serpApiKey from config when env vars are absent', async () => {
    global.fetch = vi.fn(async (url: string | URL) => {
      expect(String(url)).toContain('api.search.brave.com');
      return { json: async () => ({ web: { results: [{ title: 'Test', url: 'https://test.com', description: 'A test result' }] } }) } as Response;
    }) as unknown as typeof fetch;

    const skill = new WebSearchSkill(bus, {} as NexusConfig);
    const result = await skill.execute(makeInput('config key test', { braveApiKey: 'from-config' }));

    expect(result.success).toBe(true);
    expect((result.output as { source: string }).source).toBe('brave');
  });
});
