/**
 * GoogleProvider — LLM client using Google's Generative AI API
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import type { ILLMClient, LLMMessage, LLMOptions } from '../types.js';

export class GoogleProvider implements ILLMClient {
  private genAI: GoogleGenerativeAI;
  private model: string;

  /**
   * @param apiKey - Google AI API key
   * @param model - Model identifier (e.g. 'gemini-pro')
   */
  constructor(apiKey: string, model: string) {
    this.genAI = new GoogleGenerativeAI(apiKey);
    this.model = model;
  }

  /**
   * Get a completion from Google Gemini
   * @param messages - Conversation messages
   * @param options - LLM options
   * @returns The assistant's response text
   */
  async complete(messages: LLMMessage[], options?: LLMOptions): Promise<string> {
    const model = this.genAI.getGenerativeModel({ model: this.model });

    const systemMsg = options?.system ?? messages.find((m) => m.role === 'system')?.content ?? '';
    const userMessages = messages.filter((m) => m.role !== 'system');

    const prompt = systemMsg
      ? `${systemMsg}\n\n${userMessages.map((m) => `${m.role}: ${m.content}`).join('\n')}`
      : userMessages.map((m) => `${m.role}: ${m.content}`).join('\n');

    const result = await model.generateContent(prompt);
    return result.response.text();
  }

  /**
   * Stream a completion from Google Gemini
   * @param messages - Conversation messages
   * @param onChunk - Callback for each text chunk
   * @param options - LLM options
   */
  async stream(messages: LLMMessage[], onChunk: (chunk: string) => void, options?: LLMOptions): Promise<void> {
    const model = this.genAI.getGenerativeModel({ model: this.model });

    const systemMsg = options?.system ?? messages.find((m) => m.role === 'system')?.content ?? '';
    const userMessages = messages.filter((m) => m.role !== 'system');

    const prompt = systemMsg
      ? `${systemMsg}\n\n${userMessages.map((m) => `${m.role}: ${m.content}`).join('\n')}`
      : userMessages.map((m) => `${m.role}: ${m.content}`).join('\n');

    const result = await model.generateContentStream(prompt);

    for await (const chunk of result.stream) {
      const text = chunk.text();
      if (text) {
        onChunk(text);
      }
    }
  }

  /** @returns The model identifier */
  getModel(): string {
    return this.model;
  }

  /** @returns The provider name */
  getProvider(): string {
    return 'google';
  }
}
