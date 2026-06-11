/**
 * VisionSkill — Analyze images using LLM vision capabilities
 */
import type { EventEmitter } from 'eventemitter3';
import { readFile } from 'fs/promises';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig, ILLMClient } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class VisionSkill extends BaseSkill {
  name = 'vision';
  description = 'Analyze an image file or URL using LLM vision. Input: { imagePath?, imageUrl?, prompt? }';
  private llmClient: ILLMClient;

  constructor(masteryBus: EventEmitter, config: NexusConfig, llmClient: ILLMClient) {
    super(masteryBus, config);
    this.llmClient = llmClient;
  }

  validate(input: SkillInput): ValidationResult {
    if (!input.context.imagePath && !input.context.imageUrl)
      return { valid: false, errors: ['imagePath or imageUrl is required'] };
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const start = Date.now();
    const prompt = (input.context.prompt as string) ?? 'Describe this image in detail.';
    let base64: string;
    let mediaType = 'image/jpeg';

    if (input.context.imagePath) {
      const buf = await readFile(input.context.imagePath as string);
      base64 = buf.toString('base64');
      const ext = (input.context.imagePath as string).split('.').pop()?.toLowerCase();
      if (ext === 'png') mediaType = 'image/png';
      else if (ext === 'gif') mediaType = 'image/gif';
      else if (ext === 'webp') mediaType = 'image/webp';
    } else {
      const res = await fetch(input.context.imageUrl as string);
      const ct = res.headers.get('content-type') ?? 'image/jpeg';
      mediaType = ct.split(';')[0];
      base64 = Buffer.from(await res.arrayBuffer()).toString('base64');
    }

    // Use Anthropic vision format (works with claude models)
    const result = await this.llmClient.complete([
      {
        role: 'user',
        content: JSON.stringify([
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
          { type: 'text', text: prompt },
        ]),
      },
    ], { max_tokens: 1024, temperature: 0.3 });

    return { success: true, output: { description: result }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
  }
}
