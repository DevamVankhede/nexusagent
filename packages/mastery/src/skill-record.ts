/**
 * SkillRecord factory functions
 */

import type { SkillRecord, InstructionVersion } from '@nexusagent/core';

/**
 * Create a new SkillRecord with default values
 * @param name - Skill name
 * @param description - Skill description
 * @param initialInstruction - The initial instruction text
 * @returns A new SkillRecord
 */
export function createRecord(
  name: string,
  description: string,
  initialInstruction: string,
): SkillRecord {
  const initialVersion: InstructionVersion = {
    version: 1,
    instruction: initialInstruction,
    created_at: new Date().toISOString(),
    reason: 'initial',
  };

  return {
    name,
    description,
    confidence: 50,
    streak: 0,
    success_count: 0,
    failure_count: 0,
    instruction_versions: [initialVersion],
    pending_review: false,
    human_verified: 0,
  };
}

/**
 * Get the active (latest version) instruction from a SkillRecord
 * @param record - The skill record
 * @returns The instruction text from the highest version
 */
export function getActiveInstruction(record: SkillRecord): string {
  const latest = record.instruction_versions.reduce(
    (max, v) => (v.version > max.version ? v : max),
    record.instruction_versions[0],
  );
  return latest.instruction;
}
