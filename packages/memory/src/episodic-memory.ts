/**
 * EpisodicMemory — Tier 2: JSON file store in .nexus/memory/episodes/
 * One file per episode, named by UUID.
 */

import { readFile, writeFile, readdir, unlink, mkdir } from 'fs/promises';
import { join } from 'path';
import type { MemoryEntry } from '@nexusagent/core';

const DEFAULT_DIR = '.nexus/memory/episodes';

export class EpisodicMemory {
  private dir: string;

  /**
   * @param dir - Directory to store episode JSON files
   */
  constructor(dir: string = DEFAULT_DIR) {
    this.dir = dir;
  }

  /**
   * Store a memory entry as a JSON file
   * @param entry - The memory entry to persist
   */
  async store(entry: MemoryEntry): Promise<void> {
    try {
      await mkdir(this.dir, { recursive: true });
    } catch {
      // directory may already exist
    }
    const filePath = join(this.dir, `${entry.id}.json`);
    await writeFile(filePath, JSON.stringify(entry, null, 2), 'utf-8');
  }

  /**
   * Retrieve a memory entry by ID
   * @param id - The entry ID
   * @returns The entry or undefined if not found
   */
  async retrieve(id: string): Promise<MemoryEntry | undefined> {
    try {
      const filePath = join(this.dir, `${id}.json`);
      const raw = await readFile(filePath, 'utf-8');
      return JSON.parse(raw) as MemoryEntry;
    } catch {
      return undefined;
    }
  }

  /**
   * Search episodic memory by substring match
   * @param q - The search query
   * @param limit - Maximum number of results
   * @returns Array of matching entries
   */
  async search(q: string, limit: number = 20): Promise<MemoryEntry[]> {
    try {
      await mkdir(this.dir, { recursive: true });
    } catch {
      // ignore
    }
    const files = await readdir(this.dir);
    const jsonFiles = files.filter((f: string) => f.endsWith('.json'));
    const results: MemoryEntry[] = [];
    const lower = q.toLowerCase();

    for (const file of jsonFiles) {
      if (results.length >= limit) break;
      try {
        const raw = await readFile(join(this.dir, file), 'utf-8');
        const entry = JSON.parse(raw) as MemoryEntry;
        if (entry.content.toLowerCase().includes(lower)) {
          results.push(entry);
        }
      } catch {
        // skip corrupt files
      }
    }

    return results;
  }

  /**
   * Delete an episode file by ID
   * @param id - The entry ID to delete
   */
  async delete(id: string): Promise<void> {
    try {
      await unlink(join(this.dir, `${id}.json`));
    } catch {
      // file may not exist
    }
  }
}
