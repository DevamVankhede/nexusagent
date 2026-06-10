/**
 * Memory module types
 */

import type { MemoryEntry } from '@nexusagent/core';

/** Query parameters for memory search */
export interface MemoryQuery {
  q: string;
  tier?: 'working' | 'episodic' | 'semantic' | 'all';
  limit?: number;
  tags?: string[];
}

/** Result of a memory search operation */
export interface MemorySearchResult {
  entries: MemoryEntry[];
  total: number;
  query: MemoryQuery;
}
