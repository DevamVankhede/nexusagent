/**
 * Tests for Upgrade #7 — BrowserSkill upgraded to Playwright
 *
 * Place at: tests/unit/browser-playwright.test.ts
 *
 * NOTE: We mock the 'playwright' module entirely so these tests run fast
 * and don't require a real Chromium download in CI. A separate smoke test
 * (browser-playwright.smoke.test.ts) can run against a real browser.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'eventemitter3';
import type { NexusConfig, SkillInput } from '../../packages/core/src/types';

function makeInput(context: Record<string, unknown>): SkillInput {
  return { task: '', context, config: { provider: 'anthropic' } as NexusConfig };
}

describe('BrowserSkill (Playwright-backed)', () => {
  let bus: EventEmitter;

  beforeEach(() => {
    bus = new EventEmitter();
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.doUnmock('playwright');
  });

  describe('validate()', () => {
    it('rejects an unsupported operation', async () => {
      const { BrowserSkill } = await import('../../packages/skills/src/skills/browser');
      const skill = new BrowserSkill(bus, {} as NexusConfig);
      const result = skill.validate(makeInput({ operation: 'teleport' }));
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toMatch(/operation/i);
    });

    it('accepts each documented operation', async () => {
      const { BrowserSkill } = await import('../../packages/skills/src/skills/browser');
      const skill = new BrowserSkill(bus, {} as NexusConfig);
      for (const op of ['launch', 'navigate', 'screenshot', 'click', 'fill', 'scrape', 'evaluate']) {
        const result = skill.validate(makeInput({ operation: op, url: 'https://example.com' }));
        expect(result.valid, `operation=${op}`).toBe(true);
      }
    });

    it('rejects when operation is missing entirely', async () => {
      const { BrowserSkill } = await import('../../packages/skills/src/skills/browser');
      const skill = new BrowserSkill(bus, {} as NexusConfig);
      const result = skill.validate(makeInput({}));
      expect(result.valid).toBe(false);
    });
  });

  describe('executeInternal() with mocked Playwright', () => {
    function mockPlaywright(pageMock: Record<string, unknown>) {
      const closeMock = vi.fn();
      const newPageMock = vi.fn(async () => pageMock);
      const launchMock = vi.fn(async () => ({ newPage: newPageMock, close: closeMock }));

      vi.doMock('playwright', () => ({
        chromium: { launch: launchMock },
      }));

      return { launchMock, newPageMock, closeMock };
    }

    it('navigates to a URL and scrapes visible text', async () => {
      const pageMock = {
        goto: vi.fn(async () => undefined),
        evaluate: vi.fn(async () => 'Page body text content here'),
        url: vi.fn(() => 'https://example.com/landed'),
      };
      mockPlaywright(pageMock);

      const { BrowserSkill } = await import('../../packages/skills/src/skills/browser');
      const skill = new BrowserSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({ operation: 'scrape', url: 'https://example.com' }));

      expect(result.success).toBe(true);
      expect(pageMock.goto).toHaveBeenCalledWith('https://example.com', expect.objectContaining({ waitUntil: 'domcontentloaded' }));
      const output = result.output as { text: string; url: string };
      expect(output.text).toContain('Page body text');
      expect(output.url).toBe('https://example.com/landed');
    });

    it('clicks an element when operation=click with a selector', async () => {
      const pageMock = {
        goto: vi.fn(async () => undefined),
        click: vi.fn(async () => undefined),
      };
      mockPlaywright(pageMock);

      const { BrowserSkill } = await import('../../packages/skills/src/skills/browser');
      const skill = new BrowserSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({ operation: 'click', url: 'https://example.com', selector: '#submit' }));

      expect(result.success).toBe(true);
      expect(pageMock.click).toHaveBeenCalledWith('#submit');
      expect((result.output as { clicked: string }).clicked).toBe('#submit');
    });

    it('fills a form field when operation=fill with selector and value', async () => {
      const pageMock = {
        goto: vi.fn(async () => undefined),
        fill: vi.fn(async () => undefined),
      };
      mockPlaywright(pageMock);

      const { BrowserSkill } = await import('../../packages/skills/src/skills/browser');
      const skill = new BrowserSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({
        operation: 'fill', url: 'https://example.com', selector: '#email', value: 'test@example.com',
      }));

      expect(result.success).toBe(true);
      expect(pageMock.fill).toHaveBeenCalledWith('#email', 'test@example.com');
    });

    it('runs custom JS when operation=evaluate', async () => {
      const pageMock = {
        goto: vi.fn(async () => undefined),
        evaluate: vi.fn(async (expr: string) => `evaluated:${expr}`),
      };
      mockPlaywright(pageMock);

      const { BrowserSkill } = await import('../../packages/skills/src/skills/browser');
      const skill = new BrowserSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({
        operation: 'evaluate', url: 'https://example.com', value: 'document.title',
      }));

      expect(result.success).toBe(true);
      expect((result.output as { result: string }).result).toBe('evaluated:document.title');
    });

    it('always closes the browser, even if the operation throws', async () => {
      const pageMock = {
        goto: vi.fn(async () => { throw new Error('navigation timeout'); }),
      };
      const { closeMock } = mockPlaywright(pageMock);

      const { BrowserSkill } = await import('../../packages/skills/src/skills/browser');
      const skill = new BrowserSkill(bus, {} as NexusConfig);

      await expect(
        skill.execute(makeInput({ operation: 'scrape', url: 'https://example.com' }))
      ).resolves.toMatchObject({ success: false });

      expect(closeMock).toHaveBeenCalled();
    });

    it('launches non-headless only for the "launch" operation', async () => {
      const pageMock = { goto: vi.fn(async () => undefined) };
      const { launchMock } = mockPlaywright(pageMock);

      const { BrowserSkill } = await import('../../packages/skills/src/skills/browser');
      const skill = new BrowserSkill(bus, {} as NexusConfig);

      await skill.execute(makeInput({ operation: 'launch', url: 'https://example.com' }));
      expect(launchMock).toHaveBeenCalledWith(expect.objectContaining({ headless: false }));

      await skill.execute(makeInput({ operation: 'scrape', url: 'https://example.com' }));
      expect(launchMock).toHaveBeenLastCalledWith(expect.objectContaining({ headless: true }));
    });

    it('returns a clear error if Playwright is not installed', async () => {
      vi.doMock('playwright', () => {
        throw new Error("Cannot find module 'playwright'");
      });

      const { BrowserSkill } = await import('../../packages/skills/src/skills/browser');
      const skill = new BrowserSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({ operation: 'scrape', url: 'https://example.com' }));

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/playwright/i);
      expect(result.error).toMatch(/install/i);
    });
  });
});
