/**
 * AnthropicProvider — LLM client using Anthropic's Claude API
 */

import Anthropic from '@anthropic-ai/sdk';
import type { ILLMClient, LLMMessage, LLMOptions } from '../types.js';

export class AnthropicProvider implements ILLMClient {
  private client: Anthropic;
  private model: string;

  /**
   * @param apiKey - Anthropic API key
   * @param model - Model identifier (e.g. 'claude-sonnet-4-6')
   */
  constructor(apiKey: string, model: string) {
    this.client = new Anthropic({ apiKey });
    this.model = model;
  }

  /**
   * Get a completion from Claude
   * @param messages - Conversation messages
   * @param options - LLM options
   * @returns The assistant's response text
   */
  async complete(messages: LLMMessage[], options?: LLMOptions): Promise<string> {
    const systemMsg = options?.system ?? messages.find((m) => m.role === 'system')?.content ?? '';
    const userMessages = messages.filter((m) => m.role !== 'system');

    const anthropicMessages = userMessages.map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    }));

    let retries = 0;
    const maxRetries = 3;

    while (retries <= maxRetries) {
      try {
        const response = await this.client.messages.create({
          model: this.model,
          max_tokens: options?.max_tokens ?? 4096,
          temperature: options?.temperature ?? 0.7,
          system: systemMsg,
          messages: anthropicMessages,
        });

        const textBlock = response.content.find((c) => c.type === 'text');
        return textBlock ? textBlock.text : '';
      } catch (error: unknown) {
        const err = error as { status?: number; message?: string };
        if (err.status === 429 && retries < maxRetries) {
          retries++;
          await new Promise((r) => setTimeout(r, 5000 * retries));
          continue;
        }
        throw error;
      }
    }

    throw new Error('Anthropic rate limit exceeded after retries');
  }

  /**
   * Stream a completion from Claude
   * @param messages - Conversation messages
   * @param onChunk - Callback for each text chunk
   * @param options - LLM options
   */
  async stream(messages: LLMMessage[], onChunk: (chunk: string) => void, options?: LLMOptions): Promise<void> {
    const systemMsg = options?.system ?? messages.find((m) => m.role === 'system')?.content ?? '';
    const userMessages = messages.filter((m) => m.role !== 'system');

    const anthropicMessages = userMessages.map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    }));

    const stream = this.client.messages.stream({
      model: this.model,
      max_tokens: options?.max_tokens ?? 4096,
      temperature: options?.temperature ?? 0.7,
      system: systemMsg,
      messages: anthropicMessages,
    });

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && 'delta' in event) {
        const delta = event.delta as { text?: string };
        if (delta.text) {
          onChunk(delta.text);
        }
      }
    }
  }

  /** @returns The model identifier */
  getModel(): string {
    return this.model;
  }

  /** @returns The provider name */
  getProvider(): string {
    return 'anthropic';
  }
}
