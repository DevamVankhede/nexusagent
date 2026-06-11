/**
 * BrowserSkill — Playwright-powered browser automation
 */
import type { EventEmitter } from 'eventemitter3';
import { mkdirSync } from 'fs';
import { dirname } from 'path';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class BrowserSkill extends BaseSkill {
  name = 'browser';
  description = 'Full browser automation: launch, navigate, click, fill, screenshot, scrape. Input: { operation, url?, selector?, value?, outputPath? }';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    const op = input.context.operation as string | undefined;
    const validOps = ['launch', 'navigate', 'screenshot', 'click', 'fill', 'scrape', 'evaluate'];
    if (!op || !validOps.includes(op)) return { valid: false, errors: [`operation must be one of: ${validOps.join(', ')}`] };
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const op = input.context.operation as string;
    const url = input.context.url as string | undefined;
    const selector = input.context.selector as string | undefined;
    const value = input.context.value as string | undefined;
    const outputPath = (input.context.outputPath as string | undefined) ?? '.nexus/screenshots/screenshot.png';
    const start = Date.now();

    // Lazy import playwright so agents without it don't crash on startup
    let chromium: import('playwright').BrowserType;
    try {
      const pw = await import('playwright');
      chromium = pw.chromium;
    } catch {
      return { success: false, output: null, error: 'Playwright not installed. Run: npm install playwright && npx playwright install chromium', duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    }

    const browser = await chromium.launch({ headless: op !== 'launch' });
    const page = await browser.newPage();

    try {
      if (url) await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

      let output: unknown = { status: 'ok', op };

      if (op === 'screenshot') {
        mkdirSync(dirname(outputPath), { recursive: true });
        await page.screenshot({ path: outputPath, fullPage: true });
        output = { screenshot: outputPath };
      } else if (op === 'scrape') {
        const text = await page.evaluate('document.body.innerText') as string;
        output = { text: text.slice(0, 8000), url: page.url() };
      } else if (op === 'click' && selector) {
        await page.click(selector);
        output = { clicked: selector };
      } else if (op === 'fill' && selector && value) {
        await page.fill(selector, value);
        output = { filled: selector, value };
      } else if (op === 'evaluate' && value) {
        const result = await page.evaluate(value);
        output = { result };
      }

      return { success: true, output, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    } finally {
      await browser.close();
    }
  }
}
