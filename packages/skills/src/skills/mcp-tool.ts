/**
 * McpToolSkill — Call any MCP (Model Context Protocol) server tool
 * Input: { serverUrl, toolName, params }
 */
import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class McpToolSkill extends BaseSkill {
  name = 'mcp_tool';
  description = 'Call a tool on any MCP-compatible server. Input: { serverUrl, toolName, params }';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    if (!input.context.serverUrl) return { valid: false, errors: ['serverUrl is required'] };
    if (!input.context.toolName) return { valid: false, errors: ['toolName is required'] };
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const start = Date.now();
    const { serverUrl, toolName, params } = input.context as { serverUrl: string; toolName: string; params: Record<string, unknown> };

    try {
      // MCP JSON-RPC 2.0 call
      const res = await fetch(serverUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { name: toolName, arguments: params ?? {} },
          id: Date.now(),
        }),
        signal: AbortSignal.timeout(30000),
      });

      const json = await res.json() as Record<string, unknown>;
      if (json.error) {
        return { success: false, output: null, error: JSON.stringify(json.error), duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
      }

      return { success: true, output: json.result, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    } catch (e: unknown) {
      return { success: false, output: null, error: (e as Error).message, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    }
  }
}
