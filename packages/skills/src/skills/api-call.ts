/**
 * ApiCallSkill — Make HTTP requests
 */

import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class ApiCallSkill extends BaseSkill {
  name = 'api_call';
  description = 'Make HTTP requests with authentication support';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    const errors: string[] = [];
    const url = input.context.url as string | undefined;

    if (!url) {
      errors.push('url is required');
    } else if (!url.startsWith('http://') && !url.startsWith('https://')) {
      errors.push('url must start with http:// or https://');
    }

    return { valid: errors.length === 0, errors };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const method = (input.context.method as string) ?? 'GET';
    const url = input.context.url as string;
    const headers: Record<string, string> = { ...(input.context.headers as Record<string, string>) ?? {} };
    const body = input.context.body as string | undefined;
    const auth = input.context.auth as Record<string, string> | undefined;
    const start = Date.now();

    // Handle authentication
    if (auth) {
      switch (auth.type) {
        case 'bearer':
          headers['Authorization'] = `Bearer ${auth.token}`;
          break;
        case 'basic':
          headers['Authorization'] = `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString('base64')}`;
          break;
        case 'api_key':
          if (auth.location === 'query') {
            const separator = url.includes('?') ? '&' : '?';
            const finalUrl = `${url}${separator}${auth.key}=${auth.value}`;
            return this.makeRequest(method, finalUrl, headers, body, start);
          } else {
            headers[auth.key ?? 'X-API-Key'] = auth.value ?? '';
          }
          break;
      }
    }

    return this.makeRequest(method, url, headers, body, start);
  }

  private async makeRequest(method: string, url: string, headers: Record<string, string>, body: string | undefined, start: number): Promise<SkillResult> {
    try {
      const options: RequestInit = {
        method,
        headers,
      };

      if (body && ['POST', 'PUT', 'PATCH'].includes(method.toUpperCase())) {
        options.body = typeof body === 'string' ? body : JSON.stringify(body);
        if (!headers['Content-Type']) {
          headers['Content-Type'] = 'application/json';
        }
      }

      const response = await fetch(url, options);
      const responseBody = await response.text();

      let parsedBody: unknown;
      try {
        parsedBody = JSON.parse(responseBody);
      } catch {
        parsedBody = responseBody;
      }

      return {
        success: response.ok,
        output: {
          status: response.status,
          headers: Object.fromEntries(response.headers.entries()),
          body: parsedBody,
        },
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    } catch (error: unknown) {
      const err = error as Error;
      return {
        success: false,
        output: null,
        error: `Request failed: ${err.message}`,
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    }
  }
}
