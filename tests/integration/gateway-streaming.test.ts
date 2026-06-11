/**
 * Tests for Upgrade #10 (gateway SSE streaming) and
 * Upgrade #11 (Telegram gateway)
 *
 * Place at: tests/integration/gateway-streaming.test.ts
 *
 * NOTE: Uses supertest to drive the express app. Install with:
 *   npm install --save-dev supertest @types/supertest
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { EventEmitter } from 'eventemitter3';
import { NexusGateway } from '../../packages/gateway/src/gateway';
import { TelegramGateway } from '../../packages/gateway/src/telegram-gateway';
import { MemoryManager } from '../../packages/memory/src/index';
import { MasteryEngine } from '../../packages/mastery/src/index';
import { GoalDNAEngine } from '../../packages/goaldna/src/index';
import { SkillRegistry } from '../../packages/skills/src/index';
import type { NexusConfig, AgentResult, ILLMClient, LLMMessage, LLMOptions } from '../../packages/core/src/types';

function makeConfig(overrides: Partial<NexusConfig> = {}): NexusConfig {
  return {
    provider: 'anthropic',
    apiKey: 'test-key',
    model: 'claude-test',
    masteryEngine: true,
    masteryThreshold: 60,
    goalDNA: true,
    memory: 'session',
    channels: ['cli'],
    gateway: { port: 0, host: 'localhost', auth: false },
    slack: { enabled: false, botToken: '', appToken: '' },
    telegram: { enabled: false, botToken: '' },
    logging: { level: 'info', file: '.nexus/nexus.log' },
    maxIterations: 15,
    maxTokens: 2048,
    ...overrides,
  } as NexusConfig;
}

function makeAgentResult(output: string): AgentResult {
  return {
    output,
    goal_id: 'goal-1',
    skill_calls: [],
    total_time_ms: 12,
    success: true,
  };
}

describe('NexusGateway — SSE streaming endpoint (Upgrade #10)', () => {
  let gateway: NexusGateway;
  let bus: EventEmitter;

  beforeEach(() => {
    bus = new EventEmitter();
    const config = makeConfig({ gateway: { port: 0, host: 'localhost', auth: false } });
    const memory = MemoryManager.create();
    const mastery = MasteryEngine.create({ complete: async () => '' } as unknown as ILLMClient, bus, config);
    const goalEngine = GoalDNAEngine.create({ complete: async () => '{}' } as unknown as ILLMClient);
    const registry = new SkillRegistry();

    gateway = new NexusGateway(config, memory, mastery, goalEngine, registry);
    // Register routes (normally done in start())
    (gateway as unknown as { setupRoutes: () => void }).setupRoutes();
  });

  it('returns 503 if no agent runner has been set yet', async () => {
    const app = (gateway as unknown as { app: import('express').Express }).app;
    const res = await request(app).post('/stream').send({ input: 'hello' });
    expect(res.status).toBe(503);
  });

  it('returns 400 if "input" is missing from the request body', async () => {
    gateway.setAgentRunner(async (input: string) => makeAgentResult(`echo: ${input}`));
    const app = (gateway as unknown as { app: import('express').Express }).app;

    const res = await request(app).post('/stream').send({});
    expect(res.status).toBe(400);
  });

  it('streams an SSE response with Content-Type text/event-stream', async () => {
    gateway.setAgentRunner(async (input: string) => makeAgentResult(`echo: ${input}`));
    const app = (gateway as unknown as { app: import('express').Express }).app;

    const res = await request(app).post('/stream').send({ input: 'hello world' });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
  });

  it('the SSE body contains a "result" event with the agent output', async () => {
    gateway.setAgentRunner(async (input: string) => makeAgentResult(`processed: ${input}`));
    const app = (gateway as unknown as { app: import('express').Express }).app;

    const res = await request(app).post('/stream').send({ input: 'do the task' });

    expect(res.text).toContain('data:');
    expect(res.text).toContain('"type":"result"');
    expect(res.text).toContain('processed: do the task');
    expect(res.text).toContain('[DONE]');
  });

  it('the SSE body contains an "error" event if the agent runner throws', async () => {
    gateway.setAgentRunner(async () => { throw new Error('agent crashed'); });
    const app = (gateway as unknown as { app: import('express').Express }).app;

    const res = await request(app).post('/stream').send({ input: 'do the task' });

    expect(res.text).toContain('"type":"error"');
    expect(res.text).toContain('agent crashed');
  });
});

describe('TelegramGateway (Upgrade #11)', () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('throws if no bot token is provided in config or environment', () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    const config = makeConfig({ telegram: { enabled: true, botToken: '' } });
    expect(() => new TelegramGateway(config)).toThrow(/TELEGRAM_BOT_TOKEN/);
  });

  it('reads the bot token from config.telegram.botToken when present', () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    const config = makeConfig({ telegram: { enabled: true, botToken: 'config-token-123' } });
    expect(() => new TelegramGateway(config)).not.toThrow();
  });

  it('reads the bot token from process.env.TELEGRAM_BOT_TOKEN when config is empty', () => {
    process.env.TELEGRAM_BOT_TOKEN = 'env-token-456';
    const config = makeConfig({ telegram: { enabled: true, botToken: '' } });
    expect(() => new TelegramGateway(config)).not.toThrow();
  });

  it('polls getUpdates, runs the agent on incoming text, and replies via sendMessage', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    const config = makeConfig({ telegram: { enabled: true, botToken: 'test-token' } });
    const gateway = new TelegramGateway(config);

    const sentMessages: { chatId: number; text: string }[] = [];
    let getUpdatesCallCount = 0;

    global.fetch = vi.fn(async (url: string | URL, opts?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes('getUpdates')) {
        getUpdatesCallCount++;
        if (getUpdatesCallCount === 1) {
          return {
            json: async () => ({
              result: [
                { update_id: 100, message: { chat: { id: 555 }, text: 'hello bot' } },
              ],
            }),
          } as Response;
        }
        // Stop the loop after first batch by returning empty + triggering stop
        gateway.stop();
        return { json: async () => ({ result: [] }) } as Response;
      }
      if (urlStr.includes('sendMessage')) {
        const body = JSON.parse(opts!.body as string);
        sentMessages.push({ chatId: body.chat_id, text: body.text });
        return { json: async () => ({ ok: true }) } as Response;
      }
      return { json: async () => ({}) } as Response;
    }) as unknown as typeof fetch;

    gateway.setAgentRunner(async (input: string) => makeAgentResult(`Reply to: ${input}`));

    await gateway.start();

    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].chatId).toBe(555);
    expect(sentMessages[0].text).toContain('Reply to: hello bot');
  });

  it('truncates outgoing messages to 4096 characters (Telegram limit)', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    const config = makeConfig({ telegram: { enabled: true, botToken: 'test-token' } });
    const gateway = new TelegramGateway(config);

    const sentMessages: { text: string }[] = [];
    let polled = false;

    global.fetch = vi.fn(async (url: string | URL, opts?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes('getUpdates')) {
        if (!polled) {
          polled = true;
          return { json: async () => ({ result: [{ update_id: 1, message: { chat: { id: 1 }, text: 'long' } }] }) } as Response;
        }
        gateway.stop();
        return { json: async () => ({ result: [] }) } as Response;
      }
      if (urlStr.includes('sendMessage')) {
        const body = JSON.parse(opts!.body as string);
        sentMessages.push({ text: body.text });
      }
      return { json: async () => ({}) } as Response;
    }) as unknown as typeof fetch;

    const longOutput = 'x'.repeat(5000);
    gateway.setAgentRunner(async () => makeAgentResult(longOutput));

    await gateway.start();

    expect(sentMessages[0].text.length).toBeLessThanOrEqual(4096);
  });

  it('continues polling even if a request throws (transient network error)', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    const config = makeConfig({ telegram: { enabled: true, botToken: 'test-token' } });
    const gateway = new TelegramGateway(config);

    let attempts = 0;
    global.fetch = vi.fn(async (url: string | URL) => {
      const urlStr = String(url);
      if (urlStr.includes('getUpdates')) {
        attempts++;
        if (attempts === 1) throw new Error('ECONNRESET');
        gateway.stop();
        return { json: async () => ({ result: [] }) } as Response;
      }
      return { json: async () => ({}) } as Response;
    }) as unknown as typeof fetch;

    gateway.setAgentRunner(async (input) => makeAgentResult(input));
    await expect(gateway.start()).resolves.not.toThrow();
    expect(attempts).toBeGreaterThanOrEqual(2);
  });
});
