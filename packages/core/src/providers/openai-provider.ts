/**
 * OpenAIProvider — LLM client using OpenAI's API
 */

import OpenAI from 'openai';
import type { ILLMClient, LLMMessage, LLMOptions } from '../types.js';

export class OpenAIProvider implements ILLMClient {
  private client: OpenAI;
  private model: string;

  /**
   * @param apiKey - OpenAI API key
   * @param model - Model identifier (e.g. 'gpt-4o')
   * @param baseURL - Optional custom base URL (for NVIDIA, Together, etc.)
   */
  constructor(apiKey: string, model: string, baseURL?: string) {
    this.client = new OpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) });
    this.model = model;
  }

  /**
   * Get a completion from OpenAI
   * @param messages - Conversation messages
   * @param options - LLM options
   * @returns The assistant's response text
   */
  async complete(messages: LLMMessage[], options?: LLMOptions): Promise<string> {
    const allMessages: OpenAI.ChatCompletionMessageParam[] = [];

    if (options?.system) {
      allMessages.push({ role: 'system', content: options.system });
    }

    for (const msg of messages) {
      allMessages.push({
        role: msg.role as 'user' | 'assistant' | 'system',
        content: msg.content,
      });
    }

    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: allMessages,
      max_tokens: options?.max_tokens ?? 4096,
      temperature: options?.temperature ?? 0.7,
    });

    return response.choices[0]?.message?.content ?? '';
  }

  /**
   * Stream a completion from OpenAI
   * @param messages - Conversation messages
   * @param onChunk - Callback for each text chunk
   * @param options - LLM options
   */
  async stream(messages: LLMMessage[], onChunk: (chunk: string) => void, options?: LLMOptions): Promise<void> {
    const allMessages: OpenAI.ChatCompletionMessageParam[] = [];

    if (options?.system) {
      allMessages.push({ role: 'system', content: options.system });
    }

    for (const msg of messages) {
      allMessages.push({
        role: msg.role as 'user' | 'assistant' | 'system',
        content: msg.content,
      });
    }

    const stream = await this.client.chat.completions.create({
      model: this.model,
      messages: allMessages,
      max_tokens: options?.max_tokens ?? 4096,
      temperature: options?.temperature ?? 0.7,
      stream: true,
    });

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        onChunk(content);
      }
    }
  }

  /** @returns The model identifier */
  getModel(): string {
    return this.model;
  }

  /** @returns The provider name */
  getProvider(): string {
    return 'openai';
  }
}
