/**
 * InstructionRewriter — Uses LLM to rewrite failing skill instructions
 */

import type { ILLMClient, SkillRecord, InstructionVersion } from '@nexusagent/core';

export class InstructionRewriter {
  private llmClient: ILLMClient;

  /**
   * @param llmClient - LLM client for rewriting instructions
   */
  constructor(llmClient: ILLMClient) {
    this.llmClient = llmClient;
  }

  /**
   * Rewrite a skill's instruction based on failure patterns
   * @param record - The current skill record
   * @param failureReasons - Array of recent failure error messages
   * @returns A new InstructionVersion with the rewritten instruction
   */
  async rewrite(record: SkillRecord, failureReasons: string[]): Promise<InstructionVersion> {
    const currentInstruction = record.instruction_versions[record.instruction_versions.length - 1].instruction;
    const nextVersion = record.instruction_versions.length + 1;
    const recentFailures = failureReasons.slice(-10);

    const prompt = `You are improving an AI skill instruction. The skill is: ${record.name}.
Current instruction: ${currentInstruction}
Recent failures (last ${recentFailures.length}):
${recentFailures.join('\n')}

Rewrite the instruction to avoid these failures. Be specific and actionable.
Return ONLY the new instruction text, no explanation.`;

    try {
      const newInstruction = await this.llmClient.complete([
        { role: 'user', content: prompt },
      ], { temperature: 0.4, max_tokens: 500 });

      const trimmed = newInstruction.trim();
      if (!trimmed) {
        throw new Error('LLM returned empty instruction');
      }

      return {
        version: nextVersion,
        instruction: trimmed,
        created_at: new Date().toISOString(),
        reason: 'auto-rewrite: ' + (failureReasons[0] ?? 'degraded performance'),
      };
    } catch (error) {
      // If LLM call fails, create a minimal version bump with a note
      return {
        version: nextVersion,
        instruction: currentInstruction + '\n[NOTE: Auto-rewrite failed. Manual review recommended.]',
        created_at: new Date().toISOString(),
        reason: 'rewrite-attempt-failed: ' + String(error),
      };
    }
  }
}
