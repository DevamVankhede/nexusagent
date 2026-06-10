/**
 * MemoryManager — Routes queries across all three memory tiers
 */

import { v4 as uuidv4 } from 'uuid';
import type { MemoryEntry } from '@nexusagent/core';
import type { MemoryQuery, MemorySearchResult } from './types.js';
import { WorkingMemory } from './working-memory.js';
import { EpisodicMemory } from './episodic-memory.js';
import { SemanticMemory } from './semantic-memory.js';

export class MemoryManager {
  private working: WorkingMemory;
  private episodic: EpisodicMemory;
  private semantic: SemanticMemory;

  /**
   * @param working - WorkingMemory instance
   * @param episodic - EpisodicMemory instance
   * @param semantic - SemanticMemory instance
   */
  constructor(working: WorkingMemory, episodic: EpisodicMemory, semantic: SemanticMemory) {
    this.working = working;
    this.episodic = episodic;
    this.semantic = semantic;
  }

  /**
   * Factory method to create a MemoryManager with default tier instances
   * @param _config - NexusConfig (reserved for future use)
   * @returns A configured MemoryManager
   */
  static create(_config?: unknown): MemoryManager {
    return new MemoryManager(
      new WorkingMemory(),
      new EpisodicMemory(),
      new SemanticMemory(),
    );
  }

  /**
   * Store a new memory entry in the specified tier
   * @param content - The content to remember
   * @param tier - Which tier to store in
   * @param tags - Optional tags for categorization
   * @param source - Source of the memory
   * @returns The created MemoryEntry
   */
  async remember(
    content: string,
    tier: 'working' | 'episodic' | 'semantic',
    tags: string[] = [],
    source: string = 'agent',
  ): Promise<MemoryEntry> {
    const entry: MemoryEntry = {
      id: uuidv4(),
      tier,
      content,
      tags,
      created_at: new Date().toISOString(),
      source,
    };

    switch (tier) {
      case 'working':
        this.working.store(entry);
        break;
      case 'episodic':
        await this.episodic.store(entry);
        break;
      case 'semantic':
        await this.semantic.store(entry);
        break;
    }

    return entry;
  }

  /**
   * Recall memories matching a query
   * @param query - The memory query parameters
   * @returns Search results with matching entries
   */
  async recall(query: MemoryQuery): Promise<MemorySearchResult> {
    const tier = query.tier ?? 'all';
    const limit = query.limit ?? 20;
    let entries: MemoryEntry[] = [];

    if (tier === 'working' || tier === 'all') {
      entries.push(...this.working.search(query.q));
    }
    if (tier === 'episodic' || tier === 'all') {
      const episodicResults = await this.episodic.search(query.q, limit);
      entries.push(...episodicResults);
    }
    if (tier === 'semantic' || tier === 'all') {
      const semanticResults = await this.semantic.search(query.q, query.tags);
      entries.push(...semanticResults);
    }

    // Deduplicate by ID
    const seen = new Set<string>();
    entries = entries.filter((e) => {
      if (seen.has(e.id)) return false;
      seen.add(e.id);
      return true;
    });

    // Apply limit
    entries = entries.slice(0, limit);

    return {
      entries,
      total: entries.length,
      query,
    };
  }

  /**
   * Remove a memory entry from all tiers
   * @param id - The entry ID to forget
   */
  async forget(id: string): Promise<void> {
    this.working.delete(id);
    await this.episodic.delete(id);
    await this.semantic.delete(id);
  }
}
