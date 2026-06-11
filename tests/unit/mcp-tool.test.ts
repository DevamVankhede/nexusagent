/**
 * Tests for Upgrade #9 — new McpToolSkill
 *
 * Place at: tests/unit/mcp-tool.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'eventemitter3';
import { McpToolSkill } from '../../packages/skills/src/skills/mcp-tool';
import type { NexusConfig, SkillInput } from '../../packages/core/src/types';

function makeInput(context: Record<string, unknown>): SkillInput {
  return { task: '', context, config: { provider: 'anthropic' } as NexusConfig };
}

describe('McpToolSkill', () => {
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
    it('rejects when serverUrl is missing', () => {
      const skill = new McpToolSkill(bus, {} as NexusConfig);
      const result = skill.validate(makeInput({ toolName: 'search' }));
      expect(result.valid).toBe(false);
      expect(result.errors.join(' ')).toMatch(/serverUrl/);
    });

    it('rejects when toolName is missing', () => {
      const skill = new McpToolSkill(bus, {} as NexusConfig);
      const result = skill.validate(makeInput({ serverUrl: 'https://mcp.example.com' }));
      expect(result.valid).toBe(false);
      expect(result.errors.join(' ')).toMatch(/toolName/);
    });

    it('accepts when both serverUrl and toolName are present', () => {
      const skill = new McpToolSkill(bus, {} as NexusConfig);
      const result = skill.validate(makeInput({ serverUrl: 'https://mcp.example.com', toolName: 'search', params: {} }));
      expect(result.valid).toBe(true);
    });
  });

  describe('executeInternal()', () => {
    it('sends a JSON-RPC 2.0 tools/call request to the MCP server', async () => {
      let capturedBody: Record<string, unknown> | undefined;
      global.fetch = vi.fn(async (_url: string | URL, opts?: RequestInit) => {
        capturedBody = JSON.parse(opts!.body as string);
        return {
          json: async () => ({ jsonrpc: '2.0', id: capturedBody!.id, result: { content: [{ type: 'text', text: 'tool ran successfully' }] } }),
        } as Response;
      }) as unknown as typeof fetch;

      const skill = new McpToolSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({
        serverUrl: 'https://mcp.example.com/rpc',
        toolName: 'list_files',
        params: { path: '/tmp' },
      }));

      expect(result.success).toBe(true);
      expect(capturedBody?.jsonrpc).toBe('2.0');
      expect(capturedBody?.method).toBe('tools/call');
      expect((capturedBody?.params as Record<string, unknown>).name).toBe('list_files');
      expect((capturedBody?.params as Record<string, unknown>).arguments).toEqual({ path: '/tmp' });

      const output = result.output as { content: { type: string; text: string }[] };
      expect(output.content[0].text).toBe('tool ran successfully');
    });

    it('defaults arguments to {} when params is not provided', async () => {
      let capturedBody: Record<string, unknown> | undefined;
      global.fetch = vi.fn(async (_url: string | URL, opts?: RequestInit) => {
        capturedBody = JSON.parse(opts!.body as string);
        return { json: async () => ({ result: {} }) } as Response;
      }) as unknown as typeof fetch;

      const skill = new McpToolSkill(bus, {} as NexusConfig);
      await skill.execute(makeInput({ serverUrl: 'https://mcp.example.com/rpc', toolName: 'ping' }));

      expect((capturedBody?.params as Record<string, unknown>).arguments).toEqual({});
    });

    it('returns success:false when the MCP server responds with a JSON-RPC error', async () => {
      global.fetch = vi.fn(async () => ({
        json: async () => ({ jsonrpc: '2.0', error: { code: -32601, message: 'Method not found' } }),
      })) as unknown as typeof fetch;

      const skill = new McpToolSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({ serverUrl: 'https://mcp.example.com/rpc', toolName: 'nonexistent' }));

      expect(result.success).toBe(false);
      expect(result.error).toContain('Method not found');
    });

    it('returns success:false with an error message when the request throws (network error)', async () => {
      global.fetch = vi.fn(async () => {
        throw new Error('connect ECONNREFUSED');
      }) as unknown as typeof fetch;

      const skill = new McpToolSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({ serverUrl: 'https://down.example.com/rpc', toolName: 'search' }));

      expect(result.success).toBe(false);
      expect(result.error).toContain('ECONNREFUSED');
    });

    it('applies a request timeout (does not hang forever)', async () => {
      global.fetch = vi.fn(async (_url: string | URL, opts?: RequestInit) => {
        // Confirm an AbortSignal was provided for timeout enforcement
        expect(opts?.signal).toBeDefined();
        return { json: async () => ({ result: { ok: true } }) } as Response;
      }) as unknown as typeof fetch;

      const skill = new McpToolSkill(bus, {} as NexusConfig);
      const result = await skill.execute(makeInput({ serverUrl: 'https://mcp.example.com/rpc', toolName: 'ping' }));
      expect(result.success).toBe(true);
    });
  });
});
