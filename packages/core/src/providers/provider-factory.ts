/**
 * ProviderFactory — Creates the correct LLM provider based on config
 */

import type { NexusConfig, ILLMClient } from '../types.js';
import { AnthropicProvider } from './anthropic-provider.js';
import { OpenAIProvider } from './openai-provider.js';
import { GoogleProvider } from './google-provider.js';
import { OllamaProvider } from './ollama-provider.js';

/**
 * Create an LLM provider instance based on the config
 * @param config - NexusConfig with provider and apiKey
 * @returns An ILLMClient instance
 * @throws Error if the provider is unknown
 */
export function createProvider(config: NexusConfig): ILLMClient {
  switch (config.provider) {
    case 'anthropic':
      return new AnthropicProvider(config.apiKey, config.model);
    case 'openai':
      return new OpenAIProvider(config.apiKey, config.model, config.baseUrl);
    case 'google':
      return new GoogleProvider(config.apiKey, config.model);
    case 'ollama':
      return new OllamaProvider(config.model);
    case 'nvidia':
      return new OpenAIProvider(
        config.apiKey,
        config.model,
        config.baseUrl ?? 'https://integrate.api.nvidia.com/v1',
      );
    case 'custom':
      throw new Error('Custom provider not yet supported. Use anthropic, openai, google, or ollama.');
    case 'mistral':
      throw new Error('Mistral provider not yet supported. Use anthropic, openai, google, or ollama.');
    default:
      throw new Error(`Unknown provider: ${config.provider}`);
  }
}
