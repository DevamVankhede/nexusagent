/**
 * WebSearchSkill — Search the web using DuckDuckGo
 */

import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class WebSearchSkill extends BaseSkill {
  name = 'web_search';
  description = 'Search the web using DuckDuckGo and return top results';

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
    const query = encodeURIComponent(input.task);

    try {
      // Try DuckDuckGo Instant Answer API
      const response = await fetch(`https://api.duckduckgo.com/?q=${query}&format=json&no_redirect=1`);
      const data = await response.json() as Record<string, unknown>;

      const results: Array<{ title: string; url: string; snippet: string }> = [];

      // Abstract (main answer)
      if (data.AbstractText) {
        results.push({
          title: String(data.Heading ?? 'Result'),
          url: String(data.AbstractURL ?? ''),
          snippet: String(data.AbstractText),
        });
      }

      // Related topics
      const topics = (data.RelatedTopics ?? []) as Array<Record<string, unknown>>;
      for (const topic of topics.slice(0, 5)) {
        if (topic.Text && topic.FirstURL) {
          results.push({
            title: String(topic.Text).slice(0, 80),
            url: String(topic.FirstURL),
            snippet: String(topic.Text),
          });
        }
      }

      if (results.length === 0) {
        return {
          success: true,
          output: { results: [], message: 'No results found' },
          duration_ms: 0,
          skill_name: this.name,
          timestamp: new Date().toISOString(),
        };
      }

      return {
        success: true,
        output: { results: results.slice(0, 5) },
        duration_ms: 0,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    } catch (error: unknown) {
      const err = error as Error;
      return {
        success: false,
        output: null,
        error: `Search failed: ${err.message}`,
        duration_ms: 0,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    }
  }
}
