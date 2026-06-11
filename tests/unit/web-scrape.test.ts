/**
 * Tests for Upgrade #5 — new WebScrapeSkill
 *
 * Place at: tests/unit/web-scrape.test.ts
 *
 * Requires: cheerio (already in package.json dependencies)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'eventemitter3';
import { WebScrapeSkill } from '../../packages/skills/src/skills/web-scrape';
import type { NexusConfig, SkillInput } from '../../packages/core/src/types';

function makeInput(overrides: Partial<SkillInput['context']> = {}, task = ''): SkillInput {
  return {
    task,
    context: overrides,
    config: { provider: 'anthropic' } as NexusConfig,
  };
}

describe('WebScrapeSkill', () => {
  let bus: EventEmitter;
  const originalFetch = global.fetch;

  beforeEach(() => {
    bus = new EventEmitter();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('validate()', () => {
    it('rejects when neither url context nor task is a URL', () => {
      const skill = new WebScrapeSkill(bus, {} as NexusConfig);
      const result = skill.validate(makeInput({}, 'not a url'));
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toMatch(/URL/i);
    });

    it('rejects an empty task with no url', () => {
      const skill = new WebScrapeSkill(bus, {} as NexusConfig);
      const result = skill.validate(makeInput({}, ''));
      expect(result.valid).toBe(false);
    });

    it('accepts a valid URL passed via context.url', () => {
      const skill = new WebScrapeSkill(bus, {} as NexusConfig);
      const result = skill.validate(makeInput({ url: 'https://example.com' }));
      expect(result.valid).toBe(true);
    });

    it('accepts a valid URL passed as the raw task string', () => {
      const skill = new WebScrapeSkill(bus, {} as NexusConfig);
      const result = skill.validate(makeInput({}, 'https://example.com/article'));
      expect(result.valid).toBe(true);
    });
  });

  describe('executeInternal()', () => {
    it('extracts the page title and visible text, stripping scripts/nav/footer', async () => {
      const html = `
        <html>
          <head><title>My Article Title</title></head>
          <body>
            <nav>Navigation links here</nav>
            <script>console.log('should be removed')</script>
            <style>.x { color: red }</style>
            <header>Site Header</header>
            <main><p>This is the actual important article content.</p></main>
            <footer>Copyright footer text</footer>
          </body>
        </html>`;

      global.fetch = vi.fn(async () => ({
        text: async () => html,
      })) as unknown as typeof fetch;

      const skill = new WebScrapeSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({ url: 'https://example.com/article' }));

      expect(result.success).toBe(true);
      const output = result.output as { url: string; title: string; text: string; chars: number };
      expect(output.title).toBe('My Article Title');
      expect(output.text).toContain('important article content');
      expect(output.text).not.toContain('should be removed');
      expect(output.text).not.toContain('Navigation links here');
      expect(output.text).not.toContain('Copyright footer text');
      expect(output.chars).toBeGreaterThan(0);
    });

    it('truncates extracted text to 8000 characters', async () => {
      const longText = 'word '.repeat(5000); // ~25000 chars
      const html = `<html><head><title>Long</title></head><body><p>${longText}</p></body></html>`;

      global.fetch = vi.fn(async () => ({ text: async () => html })) as unknown as typeof fetch;

      const skill = new WebScrapeSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({ url: 'https://example.com/long' }));

      expect(result.success).toBe(true);
      const output = result.output as { text: string };
      expect(output.text.length).toBeLessThanOrEqual(8000);
    });

    it('returns success:false with an error message when fetch fails', async () => {
      global.fetch = vi.fn(async () => {
        throw new Error('ENOTFOUND example.invalid');
      }) as unknown as typeof fetch;

      const skill = new WebScrapeSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({ url: 'https://example.invalid' }));

      expect(result.success).toBe(false);
      expect(result.error).toContain('ENOTFOUND');
    });

    it('sends a User-Agent header to avoid basic bot blocking', async () => {
      let capturedHeaders: HeadersInit | undefined;
      global.fetch = vi.fn(async (_url: string | URL, opts?: RequestInit) => {
        capturedHeaders = opts?.headers;
        return { text: async () => '<html><head><title>t</title></head><body>ok</body></html>' };
      }) as unknown as typeof fetch;

      const skill = new WebScrapeSkill(bus, {} as NexusConfig);
      await skill.execute(makeInput({ url: 'https://example.com' }));

      expect(capturedHeaders).toBeDefined();
      expect(JSON.stringify(capturedHeaders)).toMatch(/User-Agent/i);
    });

    it('falls back to using task as the URL when context.url is absent', async () => {
      global.fetch = vi.fn(async (url: string | URL) => {
        expect(String(url)).toBe('https://example.com/from-task');
        return { text: async () => '<html><head><title>t</title></head><body>x</body></html>' };
      }) as unknown as typeof fetch;

      const skill = new WebScrapeSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({}, 'https://example.com/from-task'));
      expect(result.success).toBe(true);
    });
  });
});
