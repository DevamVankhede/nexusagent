/**
 * Tests for Upgrade #8 — new VisionSkill
 *
 * Place at: tests/unit/vision.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { EventEmitter } from 'eventemitter3';
import { VisionSkill } from '../../packages/skills/src/skills/vision';
import type { ILLMClient, NexusConfig, SkillInput, LLMMessage, LLMOptions } from '../../packages/core/src/types';

class StubLLM implements ILLMClient {
  public lastMessages: LLMMessage[] = [];
  public lastOptions: LLMOptions | undefined;
  constructor(private response: string) {}
  async complete(messages: LLMMessage[], options?: LLMOptions): Promise<string> {
    this.lastMessages = messages;
    this.lastOptions = options;
    return this.response;
  }
  async stream(): Promise<void> { throw new Error('not implemented'); }
  getModel(): string { return 'stub-vision'; }
  getProvider(): string { return 'stub'; }
}

function makeInput(context: Record<string, unknown>): SkillInput {
  return { task: '', context, config: { provider: 'anthropic' } as NexusConfig };
}

describe('VisionSkill', () => {
  let bus: EventEmitter;
  let dir: string;
  const originalFetch = global.fetch;

  beforeEach(() => {
    bus = new EventEmitter();
    dir = mkdtempSync(join(tmpdir(), 'nexus-vision-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('validate()', () => {
    it('rejects when neither imagePath nor imageUrl is provided', () => {
      const llm = new StubLLM('desc');
      const skill = new VisionSkill(bus, {} as NexusConfig, llm);
      const result = skill.validate(makeInput({}));
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toMatch(/imagePath|imageUrl/);
    });

    it('accepts when imagePath is provided', () => {
      const llm = new StubLLM('desc');
      const skill = new VisionSkill(bus, {} as NexusConfig, llm);
      const result = skill.validate(makeInput({ imagePath: '/tmp/foo.png' }));
      expect(result.valid).toBe(true);
    });

    it('accepts when imageUrl is provided', () => {
      const llm = new StubLLM('desc');
      const skill = new VisionSkill(bus, {} as NexusConfig, llm);
      const result = skill.validate(makeInput({ imageUrl: 'https://example.com/img.png' }));
      expect(result.valid).toBe(true);
    });
  });

  describe('executeInternal()', () => {
    it('reads a local PNG file, base64-encodes it, and sends it to the LLM as an image block', async () => {
      const filePath = join(dir, 'test.png');
      // Minimal PNG header bytes — content doesn't need to be a valid image for this test
      writeFileSync(filePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

      const llm = new StubLLM('A red square on a white background.');
      const skill = new VisionSkill(bus, {} as NexusConfig, llm);

      const result = await skill.execute(makeInput({ imagePath: filePath, prompt: 'What color is this?' }));

      expect(result.success).toBe(true);
      expect((result.output as { description: string }).description).toContain('red square');

      const userMsg = llm.lastMessages.find(m => m.role === 'user');
      expect(userMsg).toBeDefined();
      const content = JSON.parse(userMsg!.content);
      const imageBlock = content.find((c: Record<string, unknown>) => c.type === 'image');
      const textBlock = content.find((c: Record<string, unknown>) => c.type === 'text');

      expect(imageBlock.source.media_type).toBe('image/png');
      expect(imageBlock.source.type).toBe('base64');
      expect(typeof imageBlock.source.data).toBe('string');
      expect(textBlock.text).toBe('What color is this?');
    });

    it('uses a default prompt when none is provided', async () => {
      const filePath = join(dir, 'test.jpg');
      writeFileSync(filePath, Buffer.from([0xff, 0xd8, 0xff]));

      const llm = new StubLLM('A photo of a cat.');
      const skill = new VisionSkill(bus, {} as NexusConfig, llm);

      await skill.execute(makeInput({ imagePath: filePath }));

      const userMsg = llm.lastMessages.find(m => m.role === 'user');
      const content = JSON.parse(userMsg!.content);
      const textBlock = content.find((c: Record<string, unknown>) => c.type === 'text');
      expect(textBlock.text.toLowerCase()).toContain('describe');
    });

    it('detects media type from file extension (.gif, .webp)', async () => {
      const gifPath = join(dir, 'a.gif');
      writeFileSync(gifPath, Buffer.from([0x47, 0x49, 0x46]));
      const llm1 = new StubLLM('animated');
      const skill1 = new VisionSkill(bus, {} as NexusConfig, llm1);
      await skill1.execute(makeInput({ imagePath: gifPath }));
      let content = JSON.parse(llm1.lastMessages.find(m => m.role === 'user')!.content);
      expect(content.find((c: Record<string, unknown>) => c.type === 'image').source.media_type).toBe('image/gif');

      const webpPath = join(dir, 'b.webp');
      writeFileSync(webpPath, Buffer.from([0x52, 0x49, 0x46, 0x46]));
      const llm2 = new StubLLM('modern format');
      const skill2 = new VisionSkill(bus, {} as NexusConfig, llm2);
      await skill2.execute(makeInput({ imagePath: webpPath }));
      content = JSON.parse(llm2.lastMessages.find(m => m.role === 'user')!.content);
      expect(content.find((c: Record<string, unknown>) => c.type === 'image').source.media_type).toBe('image/webp');
    });

    it('fetches a remote image when imageUrl is provided and uses the response content-type', async () => {
      global.fetch = vi.fn(async () => ({
        headers: { get: (k: string) => (k === 'content-type' ? 'image/png; charset=binary' : null) },
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
      })) as unknown as typeof fetch;

      const llm = new StubLLM('A logo.');
      const skill = new VisionSkill(bus, {} as NexusConfig, llm);

      const result = await skill.execute(makeInput({ imageUrl: 'https://example.com/logo.png', prompt: 'Identify this logo' }));

      expect(result.success).toBe(true);
      const content = JSON.parse(llm.lastMessages.find(m => m.role === 'user')!.content);
      const imageBlock = content.find((c: Record<string, unknown>) => c.type === 'image');
      expect(imageBlock.source.media_type).toBe('image/png');
    });

    it('passes bounded max_tokens and low temperature to the LLM', async () => {
      const filePath = join(dir, 'test.png');
      writeFileSync(filePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

      const llm = new StubLLM('desc');
      const skill = new VisionSkill(bus, {} as NexusConfig, llm);
      await skill.execute(makeInput({ imagePath: filePath }));

      expect(llm.lastOptions?.max_tokens).toBeGreaterThan(0);
      expect(llm.lastOptions?.temperature).toBeLessThanOrEqual(0.5);
    });
  });
});
