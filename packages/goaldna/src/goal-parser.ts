/**
 * GoalParser — Parses raw user input into a structured GoalObject
 */

import { z } from 'zod';
import type { ILLMClient, NexusConfig, GoalObject } from '@nexusagent/core';

const GoalObjectSchema = z.object({
  intent: z.string().min(1),
  success_criteria: z.array(z.string()).min(1),
  constraints: z.array(z.string()).default([]),
  complexity_score: z.number().min(1).max(10),
});

const PARSE_PROMPT = `You are a goal parser for an AI agent. Given the user's input, extract a structured goal.

Return ONLY valid JSON with this exact structure:
{
  "intent": "one sentence describing what the user wants to achieve",
  "success_criteria": ["list of measurable criteria for success"],
  "constraints": ["list of constraints or limitations"],
  "complexity_score": 5
}

complexity_score must be an integer from 1 (trivial) to 10 (extremely complex).
Return ONLY the JSON, no markdown, no explanation.`;

export class GoalParser {
  private llmClient: ILLMClient;

  /**
   * @param llmClient - LLM client for parsing
   */
  constructor(llmClient: ILLMClient) {
    this.llmClient = llmClient;
  }

  /**
   * Parse raw user input into a GoalObject
   * @param rawInput - The user's raw text input
   * @param _config - NexusConfig for context
   * @returns Parsed GoalObject
   */
  async parse(rawInput: string, _config: NexusConfig): Promise<GoalObject> {
    try {
      const response = await this.llmClient.complete([
        { role: 'system', content: PARSE_PROMPT },
        { role: 'user', content: rawInput },
      ], { temperature: 0.2, max_tokens: 500 });

      const cleaned = response.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(cleaned);
      return GoalObjectSchema.parse(parsed);
    } catch (error) {
      // Fallback: create a basic goal object from the raw input
      return {
        intent: rawInput,
        success_criteria: ['Task completed successfully'],
        constraints: [],
        complexity_score: 5,
      };
    }
  }
}
