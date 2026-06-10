/**
 * BrowserSkill — Launch browser and basic automation
 */

import type { EventEmitter } from 'eventemitter3';
import { spawn } from 'child_process';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class BrowserSkill extends BaseSkill {
  name = 'browser';
  description = 'Launch browser, navigate URLs, basic automation';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    const errors: string[] = [];
    const op = input.context.operation as string | undefined;
    const validOps = ['launch', 'navigate', 'screenshot', 'click', 'fill', 'scrape'];

    if (!op) {
      errors.push('operation is required');
    } else if (!validOps.includes(op)) {
      errors.push(`Unsupported operation: ${op}. Supported: ${validOps.join(', ')}`);
    }

    if (op !== 'launch' && !input.context.url) {
      errors.push('url is required');
    }

    return { valid: errors.length === 0, errors };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const start = Date.now();
    const op = input.context.operation as string;

    // Launch real browser
    if (op === 'launch' || op === 'navigate') {
      const url = (input.context.url as string) || 'about:blank';
      const launched = this.launchBrowser(url);
      if (launched) {
        return {
          success: true,
          output: { message: `Browser launched: ${url}`, url },
          duration_ms: Date.now() - start,
          skill_name: this.name,
          timestamp: new Date().toISOString(),
        };
      }
      return {
        success: false,
        output: null,
        error: 'Failed to launch browser. No supported browser found (Chrome, Edge, Firefox).',
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    }

    // For automation ops, try puppeteer
    try {
      const puppeteerMod = await (Function('return import("puppeteer")')() as Promise<Record<string, Record<string, Function>>>);
      const puppeteerDefault = puppeteerMod.default;
      const browser = await puppeteerDefault.launch({ headless: true }) as Record<string, Function>;
      const page = await (browser.newPage as Function)() as Record<string, Function>;

      try {
        const url = input.context.url as string;
        await (page.goto as Function)(url, { timeout: 30000, waitUntil: 'domcontentloaded' });

        switch (op) {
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
        error: `Operation "${op}" requires puppeteer. Install: npm install puppeteer. For launching a real browser, use operation "launch".`,
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    }
  }

  /** Launch the user's default browser with a URL */
  private launchBrowser(url: string): boolean {
    const platform = process.platform;
    let cmd: string;
    let args: string[];

    if (platform === 'win32') {
      // Use start without empty title — just the URL
      cmd = 'cmd';
      args = ['/c', 'start', url];
    } else if (platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }

    try {
      const proc = spawn(cmd, args, {
        detached: true,
        stdio: 'ignore',
        shell: platform === 'win32',
      });
      proc.unref();
      return true;
    } catch {
      return false;
    }
  }
}
