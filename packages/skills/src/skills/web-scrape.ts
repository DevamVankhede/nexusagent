/**
 * WebScrapeSkill — Fetch and extract clean text from any URL
 */
import type { EventEmitter } from 'eventemitter3';
import * as cheerio from 'cheerio';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class WebScrapeSkill extends BaseSkill {
  name = 'web_scrape';
  description = 'Fetch a URL and extract clean readable text content from the page';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    const url = (input.context.url as string) ?? input.task;
    if (!url || !url.startsWith('http')) return { valid: false, errors: ['A valid URL is required'] };
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const url = (input.context.url as string) ?? input.task;
    const start = Date.now();
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 NexusAgent/1.0' }, signal: AbortSignal.timeout(15000) });
      const html = await res.text();
      const $ = cheerio.load(html);

      // Remove noise
      $('script, style, nav, footer, header, aside, [class*="ad"], [id*="ad"]').remove();

      // Extract title + body text
      const title = $('title').text().trim();
      const bodyText = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 8000);

      return {
        success: true,
        output: { url, title, text: bodyText, chars: bodyText.length },
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    } catch (e: unknown) {
      return { success: false, output: null, error: (e as Error).message, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    }
  }
}
