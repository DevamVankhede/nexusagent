/**
 * Seed Mastery — Creates test skill records with varied confidence levels
 * Run with: npx tsx tests/e2e/seed-mastery.ts
 */

import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import type { SkillRecord } from '../../packages/core/src/types';

const MASTERY_FILE = '.nexus/mastery/skills.json';

function createSeedRecord(
  name: string,
  confidence: number,
  successes: number,
  failures: number,
): SkillRecord {
  return {
    name,
    description: `Seed record for ${name}`,
    confidence,
    streak: successes > failures ? Math.min(successes, 10) : -Math.min(failures, 5),
    success_count: successes,
    failure_count: failures,
    instruction_versions: [
      {
        version: 1,
        instruction: `Default instruction for ${name}`,
        created_at: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
        reason: 'initial',
      },
    ],
    pending_review: confidence < 60,
    human_verified: 0,
  };
}

async function seed(): Promise<void> {
  await mkdir('.nexus/mastery', { recursive: true });

  const records: Record<string, SkillRecord> = {
    web_search: createSeedRecord('web_search', 82, 45, 12),
    file_ops: createSeedRecord('file_ops', 91, 80, 8),
    code_exec: createSeedRecord('code_exec', 75, 30, 10),
    memory_recall: createSeedRecord('memory_recall', 88, 55, 7),
    api_call: createSeedRecord('api_call', 67, 25, 15),
    mastery_audit: createSeedRecord('mastery_audit', 95, 90, 3),
    goal_explain: createSeedRecord('goal_explain', 85, 40, 6),
    skill_forge: createSeedRecord('skill_forge', 42, 10, 18),
    browser: createSeedRecord('browser', 35, 8, 22),
    email: createSeedRecord('email', 78, 35, 10),
    shell: createSeedRecord('shell', 89, 60, 7),
    date_time: createSeedRecord('date_time', 96, 95, 2),
  };

  await writeFile(MASTERY_FILE, JSON.stringify(records, null, 2), 'utf-8');
  console.log(`Seeded ${Object.keys(records).length} skill records to ${MASTERY_FILE}`);
}

seed().catch(console.error);
