/**
 * WorkingMemory — Tier 1: In-process Map, clears on session end
 */

import type { MemoryEntry } from '@nexusagent/core';

export class WorkingMemory {
  private store_: Map<string, MemoryEntry> = new Map();

  /**
   * Store a memory entry in working memory
   * @param entry - The memory entry to store
   */
  store(entry: MemoryEntry): void {
    this.store_.set(entry.id, entry);
  }

  /**
   * Retrieve a memory entry by ID
   * @param id - The entry ID
   * @returns The entry or undefined if not found
   */
  retrieve(id: string): MemoryEntry | undefined {
    return this.store_.get(id);
  }

  /**
   * Search working memory by substring match on content
   * @param q - The search query string
   * @returns Array of matching entries
   */
  search(q: string): MemoryEntry[] {
    const lower = q.toLowerCase();
    const results: MemoryEntry[] = [];
    for (const entry of this.store_.values()) {
      if (entry.content.toLowerCase().includes(lower)) {
        results.push(entry);
      }
    }
    return results;
  }

  /** Clear all working memory entries */
  clear(): void {
    this.store_.clear();
  }

  /**
   * Get the number of entries in working memory
   * @returns Entry count
   */
  size(): number {
    return this.store_.size;
  }

  /**
   * Remove a specific entry by ID
   * @param id - The entry ID to remove
   */
  delete(id: string): void {
    this.store_.delete(id);
  }
}
