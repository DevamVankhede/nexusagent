/**
 * GoalStore — Persists GoalDNA records as JSON files
 */

import { readFile, writeFile, readdir, unlink, mkdir } from 'fs/promises';
import { join } from 'path';
import type { GoalDNA } from '@nexusagent/core';

const DEFAULT_DIR = '.nexus/goals';

export class GoalStore {
  private dir: string;

  /**
   * @param dir - Directory to store goal JSON files
   */
  constructor(dir: string = DEFAULT_DIR) {
    this.dir = dir;
  }

  /**
   * Save a GoalDNA record to disk
   * @param dna - The GoalDNA record to persist
   */
  async save(dna: GoalDNA): Promise<void> {
    try {
      await mkdir(this.dir, { recursive: true });
    } catch {
      // dir exists
    }
    const filePath = join(this.dir, `${dna.id}.json`);
    await writeFile(filePath, JSON.stringify(dna, null, 2), 'utf-8');
  }

  /**
   * Load a GoalDNA record from disk
   * @param id - The goal ID
   * @returns The GoalDNA record
   * @throws Error if not found
   */
  async load(id: string): Promise<GoalDNA> {
    const filePath = join(this.dir, `${id}.json`);
    const raw = await readFile(filePath, 'utf-8');
    return JSON.parse(raw) as GoalDNA;
  }

  /**
   * List all stored goal IDs
   * @returns Array of goal IDs (without .json extension)
   */
  async list(): Promise<string[]> {
    try {
      const files = await readdir(this.dir);
      return files
        .filter((f: string) => f.endsWith('.json'))
        .map((f: string) => f.replace('.json', ''));
    } catch {
      return [];
    }
  }

  /**
   * Delete a goal record
   * @param id - The goal ID to delete
   */
  async delete(id: string): Promise<void> {
    try {
      await unlink(join(this.dir, `${id}.json`));
    } catch {
      // file may not exist
    }
  }
}
