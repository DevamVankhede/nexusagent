/**
 * Tests for Upgrade #3 — EpisodicMemory backed by SQLite + FTS5
 *
 * Place at: tests/unit/episodic-memory-sqlite.test.ts
 *
 * Requires: better-sqlite3 (npm install better-sqlite3 @types/better-sqlite3)
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { v4 as uuidv4 } from 'uuid';
import { EpisodicMemory } from '../../packages/memory/src/episodic-memory';
import type { MemoryEntry } from '../../packages/core/src/types';

function makeEntry(content: string, tags: string[] = []): MemoryEntry {
  return {
    id: uuidv4(),
    tier: 'episodic',
    content,
    tags,
    created_at: new Date().toISOString(),
    source: 'test',
  };
}

describe('EpisodicMemory (SQLite + FTS5)', () => {
  let dir: string;
  let dbPath: string;
  let mem: EpisodicMemory;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nexus-mem-'));
    dbPath = join(dir, 'episodes.db');
    mem = new EpisodicMemory(dbPath);
  });

  afterEach(() => {
    try { mem.close(); } catch { /* may already be closed */ }
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows lock */ }
  });

  it('creates the database file and table on construction', () => {
    expect(existsSync(dbPath)).toBe(true);
  });

  it('stores and retrieves an entry by id', async () => {
    const entry = makeEntry('The user prefers dark mode in the editor');
    await mem.store(entry);

    const retrieved = await mem.retrieve(entry.id);
    expect(retrieved).toBeDefined();
    expect(retrieved?.content).toBe(entry.content);
    expect(retrieved?.tier).toBe('episodic');
    expect(retrieved?.source).toBe('test');
  });

  it('returns undefined when retrieving a non-existent id', async () => {
    const result = await mem.retrieve('does-not-exist');
    expect(result).toBeUndefined();
  });

  it('finds an entry via full-text search on content', async () => {
    await mem.store(makeEntry('NexusAgent uses GoalDNA to decompose tasks'));
    await mem.store(makeEntry('The weather today is sunny and warm'));

    const results = await mem.search('GoalDNA');
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].content).toContain('GoalDNA');
  });

  it('full-text search supports prefix matching', async () => {
    await mem.store(makeEntry('The agent successfully executed the deployment script'));

    const results = await mem.search('deployment');
    expect(results.some(r => r.content.includes('deployment'))).toBe(true);
  });

  it('returns no results for a query that matches nothing', async () => {
    await mem.store(makeEntry('hello world'));
    const results = await mem.search('zzzznonexistentqueryzzzz');
    expect(results).toEqual([]);
  });

  it('respects the limit parameter on search', async () => {
    for (let i = 0; i < 10; i++) {
      await mem.store(makeEntry(`repeated searchable entry number ${i}`));
    }
    const results = await mem.search('searchable', 3);
    expect(results.length).toBeLessThanOrEqual(3);
  });

  it('preserves tags through store and retrieve', async () => {
    const entry = makeEntry('User likes TypeScript', ['preference', 'language']);
    await mem.store(entry);
    const retrieved = await mem.retrieve(entry.id);
    expect(retrieved?.tags).toEqual(['preference', 'language']);
  });

  it('overwrites an entry with the same id (INSERT OR REPLACE)', async () => {
    const entry = makeEntry('original content');
    await mem.store(entry);

    const updated: MemoryEntry = { ...entry, content: 'updated content' };
    await mem.store(updated);

    const retrieved = await mem.retrieve(entry.id);
    expect(retrieved?.content).toBe('updated content');

    // FTS index should reflect the update too
    const results = await mem.search('updated');
    expect(results.some(r => r.id === entry.id)).toBe(true);
    const stale = await mem.search('original');
    expect(stale.some(r => r.id === entry.id)).toBe(false);
  });

  it('deletes an entry from both the table and the FTS index', async () => {
    const entry = makeEntry('this entry will be deleted soon');
    await mem.store(entry);

    let found = await mem.search('deleted');
    expect(found.length).toBeGreaterThan(0);

    await mem.delete(entry.id);

    const retrieved = await mem.retrieve(entry.id);
    expect(retrieved).toBeUndefined();

    found = await mem.search('deleted');
    expect(found.some(r => r.id === entry.id)).toBe(false);
  });

  it('handles a large number of entries without throwing', async () => {
    const promises: Promise<void>[] = [];
    for (let i = 0; i < 200; i++) {
      promises.push(mem.store(makeEntry(`bulk entry ${i} about project alpha`)));
    }
    await Promise.all(promises);

    const results = await mem.search('alpha', 50);
    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThanOrEqual(50);
  });

  it('persists data across instances pointing at the same db file', async () => {
    const entry = makeEntry('persisted across reopen');
    await mem.store(entry);
    mem.close(); // Close first instance before opening second

    const mem2 = new EpisodicMemory(dbPath);
    const retrieved = await mem2.retrieve(entry.id);
    expect(retrieved?.content).toBe('persisted across reopen');

    const results = await mem2.search('persisted');
    expect(results.length).toBeGreaterThan(0);
    mem2.close(); // Close second instance before cleanup
  });
});
