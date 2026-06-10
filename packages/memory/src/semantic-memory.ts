/**
 * SemanticMemory — Tier 3: JSON index of facts in .nexus/memory/facts.json
 * Loads full array on construction, keeps in memory, flushes on write.
 */

import { readFile, writeFile, mkdir } from 'fs/promises';
import { dirname } from 'path';
import type { MemoryEntry } from '@nexusagent/core';

const DEFAULT_FILE = '.nexus/memory/facts.json';

export class SemanticMemory {
  private filePath: string;
  private entries: MemoryEntry[] = [];
  private loaded = false;

  /**
   * @param filePath - Path to the facts JSON file
   */
  constructor(filePath: string = DEFAULT_FILE) {
    this.filePath = filePath;
  }

  /**
   * Load the facts array from disk into memory
   */
  private async load(): Promise<void> {
    if (this.loaded) return;
    try {
      const raw = await readFile(this.filePath, 'utf-8');
      this.entries = JSON.parse(raw) as MemoryEntry[];
    } catch {
      this.entries = [];
    }
    this.loaded = true;
  }

  /**
   * Flush the in-memory array to disk
   */
  private async flush(): Promise<void> {
    try {
      await mkdir(dirname(this.filePath), { recursive: true });
    } catch {
      // ignore
    }
    await writeFile(this.filePath, JSON.stringify(this.entries, null, 2), 'utf-8');
  }

  /**
   * Store a new semantic memory entry
   * @param entry - The memory entry to store
   */
  async store(entry: MemoryEntry): Promise<void> {
    await this.load();
    this.entries.push(entry);
    await this.flush();
  }

  /**
   * Search semantic memory by query and optional tags
   * @param q - Search query string
   * @param tags - Optional tags to filter by
   * @returns Array of matching entries
   */
  async search(q: string, tags?: string[]): Promise<MemoryEntry[]> {
    await this.load();
    const lower = q.toLowerCase();
    return this.entries.filter((entry) => {
      const matchesContent = entry.content.toLowerCase().includes(lower);
      if (!matchesContent) return false;
      if (tags && tags.length > 0) {
        return tags.some((tag) => entry.tags.includes(tag));
      }
      return true;
    });
  }

  /**
   * Retrieve a specific entry by ID
   * @param id - The entry ID
   * @returns The entry or undefined
   */
  async retrieve(id: string): Promise<MemoryEntry | undefined> {
    await this.load();
    return this.entries.find((e) => e.id === id);
  }

  /**
   * Delete an entry by ID
   * @param id - The entry ID to remove
   */
  async delete(id: string): Promise<void> {
    await this.load();
    this.entries = this.entries.filter((e) => e.id !== id);
    await this.flush();
  }
}
