/**
 * MasteryStore — Reads/writes skill records to .nexus/mastery/skills.json
 */

import { readFile, writeFile, mkdir, rename } from 'fs/promises';
import { dirname } from 'path';
import type { SkillRecord } from '@nexusagent/core';

const DEFAULT_FILE = '.nexus/mastery/skills.json';

export class MasteryStore {
  private filePath: string;

  /**
   * @param filePath - Path to the skills JSON file
   */
  constructor(filePath: string = DEFAULT_FILE) {
    this.filePath = filePath;
  }

  /**
   * Load all skill records from disk
   * @returns Record of skill name to SkillRecord
   */
  async load(): Promise<Record<string, SkillRecord>> {
    try {
      const raw = await readFile(this.filePath, 'utf-8');
      return JSON.parse(raw) as Record<string, SkillRecord>;
    } catch {
      return {};
    }
  }

  /**
   * Save all skill records to disk (atomic write: write to .tmp then rename)
   * @param records - All skill records to persist
   */
  async save(records: Record<string, SkillRecord>): Promise<void> {
    try {
      await mkdir(dirname(this.filePath), { recursive: true });
    } catch {
      // dir exists
    }
    const tmpPath = this.filePath + '.tmp';
    await writeFile(tmpPath, JSON.stringify(records, null, 2), 'utf-8');
    try {
      await rename(tmpPath, this.filePath);
    } catch {
      // On Windows rename can fail if target is locked; fallback to direct write
      await writeFile(this.filePath, JSON.stringify(records, null, 2), 'utf-8');
    }
  }

  /**
   * Get a single skill record by name
   * @param skillName - The skill name
   * @returns The skill record or undefined
   */
  async getRecord(skillName: string): Promise<SkillRecord | undefined> {
    const records = await this.load();
    return records[skillName];
  }

  /**
   * Insert or update a skill record
   * @param record - The skill record to upsert
   */
  async upsertRecord(record: SkillRecord): Promise<void> {
    const records = await this.load();
    records[record.name] = record;
    await this.save(records);
  }
}
