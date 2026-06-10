/**
 * OllamaProvider — LLM client using Ollama's local REST API
 */

import type { ILLMClient, LLMMessage, LLMOptions } from '../types.js';

export class OllamaProvider implements ILLMClient {
  private model: string;
  private baseUrl: string;

  /**
   * @param model - Model identifier (e.g. 'llama3', 'mistral')
   * @param baseUrl - Ollama API base URL
   */
  constructor(model: string, baseUrl: string = 'http://localhost:11434') {
    this.model = model;
    this.baseUrl = baseUrl;
  }

  /**
   * Get a completion from Ollama
   * @param messages - Conversation messages
   * @param options - LLM options
   * @returns The assistant's response text
   */
  async complete(messages: LLMMessage[], options?: LLMOptions): Promise<string> {
    const allMessages = [...messages];
    if (options?.system) {
      allMessages.unshift({ role: 'system', content: options.system });
    }

    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        messages: allMessages.map((m) => ({ role: m.role, content: m.content })),
        stream: false,
        options: {
          temperature: options?.temperature ?? 0.7,
          num_predict: options?.max_tokens ?? 4096,
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as { message?: { content?: string } };
    return data.message?.content ?? '';
  }

  /**
   * Stream a completion from Ollama
   * @param messages - Conversation messages
   * @param onChunk - Callback for each text chunk
   * @param options - LLM options
   */
  async stream(messages: LLMMessage[], onChunk: (chunk: string) => void, options?: LLMOptions): Promise<void> {
    const allMessages = [...messages];
    if (options?.system) {
      allMessages.unshift({ role: 'system', content: options.system });
    }

    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        messages: allMessages.map((m) => ({ role: m.role, content: m.content })),
        stream: true,
        options: {
          temperature: options?.temperature ?? 0.7,
          num_predict: options?.max_tokens ?? 4096,
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status} ${response.statusText}`);
    }

    if (!response.body) {
      throw new Error('Ollama streaming response has no body');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const text = decoder.decode(value);
      const lines = text.split('\n').filter((l) => l.trim());

      for (const line of lines) {
        try {
          const data = JSON.parse(line) as { message?: { content?: string }; done?: boolean };
          if (data.message?.content) {
            onChunk(data.message.content);
          }
          if (data.done) return;
        } catch {
          // skip malformed lines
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
    return 'ollama';
  }
}
