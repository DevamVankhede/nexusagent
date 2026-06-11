/**
 * WebSearchSkill — Search the web using Brave Search, SerpAPI, or DuckDuckGo
 */

import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class WebSearchSkill extends BaseSkill {
  name = 'web_search';
  description = 'Search the web using Brave Search, SerpAPI, or DuckDuckGo and return top results';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    if (!input.task || input.task.trim().length === 0) {
      return { valid: false, errors: ['Search query cannot be empty'] };
    }
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const query = input.task;
    const start = Date.now();

    // Try Brave Search if API key configured
    const braveKey = process.env.BRAVE_SEARCH_API_KEY ?? (input.config as Record<string, unknown>).braveApiKey as string;
    if (braveKey) {
      try {
        const res = await fetch(
          `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=5`,
          { headers: { 'Accept': 'application/json', 'X-Subscription-Token': braveKey } }
        );
        const data = await res.json() as Record<string, unknown>;
        const webResults = (data.web as Record<string, unknown>)?.results as Record<string, unknown>[] ?? [];
        const results = webResults.slice(0, 5).map(r => ({
          title: String(r.title ?? ''),
          url: String(r.url ?? ''),
          snippet: String(r.description ?? ''),
        }));
        if (results.length > 0) {
          return { success: true, output: { results, source: 'brave' }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
        }
      } catch { /* fallthrough */ }
    }

    // Try SerpAPI if key configured
    const serpKey = process.env.SERP_API_KEY ?? (input.config as Record<string, unknown>).serpApiKey as string;
    if (serpKey) {
      try {
        const res = await fetch(`https://serpapi.com/search.json?q=${encodeURIComponent(query)}&num=5&api_key=${serpKey}`);
        const data = await res.json() as Record<string, unknown>;
        const organic = (data.organic_results as Record<string, unknown>[] ?? []).slice(0, 5);
        const results = organic.map(r => ({ title: String(r.title), url: String(r.link), snippet: String(r.snippet ?? '') }));
        if (results.length > 0) {
          return { success: true, output: { results, source: 'serp' }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
        }
      } catch { /* fallthrough */ }
    }

    // Fallback: DuckDuckGo Instant Answer
    try {
      const res = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_redirect=1`);
      const data = await res.json() as Record<string, unknown>;
      const results: { title: string; url: string; snippet: string }[] = [];
      if (data.AbstractText) {
        results.push({ title: String(data.Heading ?? 'Result'), url: String(data.AbstractURL ?? ''), snippet: String(data.AbstractText) });
      }
      const topics = (data.RelatedTopics ?? []) as Record<string, unknown>[];
      for (const t of topics.slice(0, 5)) {
        if (t.Text && t.FirstURL) {
          results.push({ title: String(t.Text).slice(0, 80), url: String(t.FirstURL), snippet: String(t.Text) });
        }
      }
      return { success: true, output: { results: results.slice(0, 5), source: 'duckduckgo' }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    } catch (e: unknown) {
      return { success: false, output: null, error: `All search backends failed: ${(e as Error).message}`, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    }
  }
}
