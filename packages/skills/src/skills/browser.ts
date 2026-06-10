/**
 * BrowserSkill — Browser automation (placeholder — requires puppeteer)
 * Note: Puppeteer was removed from dependencies. This skill provides the interface
 * but requires puppeteer to be installed separately.
 */

import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class BrowserSkill extends BaseSkill {
  name = 'browser';
  description = 'Browser automation: navigate, screenshot, click, fill, scrape';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    const errors: string[] = [];
    const op = input.context.operation as string | undefined;
    const validOps = ['navigate', 'screenshot', 'click', 'fill', 'scrape'];

    if (!op) {
      errors.push('operation is required');
    } else if (!validOps.includes(op)) {
      errors.push(`Unsupported operation: ${op}. Supported: ${validOps.join(', ')}`);
    }

    if (!input.context.url) {
      errors.push('url is required');
    }

    return { valid: errors.length === 0, errors };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const start = Date.now();

    // Check if puppeteer is available
    try {
      // Dynamic import — puppeteer is an optional dependency
      const puppeteerMod = await (Function('return import("puppeteer")')() as Promise<Record<string, Record<string, Function>>>);
      const puppeteerDefault = puppeteerMod.default;
      const browser = await puppeteerDefault.launch({ headless: true }) as Record<string, Function>;
      const page = await (browser.newPage as Function)() as Record<string, Function>;

      try {
        const url = input.context.url as string;
        const op = input.context.operation as string;

        await (page.goto as Function)(url, { timeout: 30000, waitUntil: 'domcontentloaded' });

        switch (op) {
          case 'navigate': {
            const title = await (page.title as Function)();
            const content = await (page.evaluate as Function)('document.body.innerText');
            return { success: true, output: { title, content }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
          }
          case 'screenshot': {
            const screenshot = await (page.screenshot as Function)({ encoding: 'base64' });
            return { success: true, output: { screenshot: String(screenshot) }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
          }
          case 'click': {
            const selector = input.context.selector as string;
            await (page.click as Function)(selector);
            return { success: true, output: { clicked: selector }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
          }
          case 'fill': {
            const selector = input.context.selector as string;
            const value = input.context.value as string;
            await (page.type as Function)(selector, value);
            return { success: true, output: { filled: selector }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
          }
          case 'scrape': {
            const selector = input.context.selector as string;
            const text = await (page.evaluate as Function)(`(() => { const el = document.querySelector('${selector}'); return el ? el.textContent : ''; })()`);
            return { success: true, output: { text }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
          }
          default:
            return { success: false, output: null, error: `Unknown operation: ${op}`, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
        }
      } finally {
        await (browser.close as Function)();
      }
    } catch {
      return {
        success: false,
        output: null,
        error: 'Browser skill requires puppeteer. Install with: npm install puppeteer',
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    }
  }
}
