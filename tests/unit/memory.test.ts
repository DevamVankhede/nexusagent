import { describe, it, expect, beforeEach } from 'vitest';
import { WorkingMemory } from '../../packages/memory/src/working-memory';
import { EpisodicMemory } from '../../packages/memory/src/episodic-memory';
import { SemanticMemory } from '../../packages/memory/src/semantic-memory';
import { MemoryManager } from '../../packages/memory/src/memory-manager';
import type { MemoryEntry } from '../../packages/core/src/types';
import { join } from 'path';
import { tmpdir } from 'os';
import { v4 as uuidv4 } from 'uuid';

function makeEntry(overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    id: uuidv4(),
    tier: 'working',
    content: 'test content',
    tags: ['test'],
    created_at: new Date().toISOString(),
    source: 'test',
    ...overrides,
  };
}

describe('WorkingMemory', () => {
  let wm: WorkingMemory;

  beforeEach(() => {
    wm = new WorkingMemory();
  });

  it('should store and retrieve by id', () => {
    const entry = makeEntry();
    wm.store(entry);
    expect(wm.retrieve(entry.id)).toEqual(entry);
  });

  it('should return undefined for missing id', () => {
    expect(wm.retrieve('nonexistent')).toBeUndefined();
  });

  it('should search by content substring', () => {
    wm.store(makeEntry({ content: 'hello world' }));
    wm.store(makeEntry({ content: 'goodbye world' }));
    wm.store(makeEntry({ content: 'hello again' }));

    const results = wm.search('hello');
    expect(results).toHaveLength(2);
  });

  it('should clear all entries', () => {
    wm.store(makeEntry());
    wm.store(makeEntry());
    expect(wm.size()).toBe(2);
    wm.clear();
    expect(wm.size()).toBe(0);
  });

  it('should delete specific entry', () => {
    const entry = makeEntry();
    wm.store(entry);
    wm.delete(entry.id);
    expect(wm.retrieve(entry.id)).toBeUndefined();
  });
});

describe('EpisodicMemory', () => {
  let em: EpisodicMemory;
  const testDir = join(tmpdir(), `nexus-test-episodes-${Date.now()}`);

  beforeEach(() => {
    em = new EpisodicMemory(testDir);
  });

  it('should store and retrieve by id', async () => {
    const entry = makeEntry({ tier: 'episodic' });
    await em.store(entry);
    const retrieved = await em.retrieve(entry.id);
    expect(retrieved).toEqual(entry);
  });

  it('should return undefined for missing id', async () => {
    expect(await em.retrieve('nonexistent')).toBeUndefined();
  });

  it('should search entries', async () => {
    await em.store(makeEntry({ content: 'episodic search test alpha', tier: 'episodic' }));
    await em.store(makeEntry({ content: 'episodic search test beta', tier: 'episodic' }));

    const results = await em.search('episodic search test');
    expect(results.length).toBeGreaterThanOrEqual(2);
  });
});

describe('SemanticMemory', () => {
  let sm: SemanticMemory;
  const testFile = join(tmpdir(), `nexus-test-facts-${Date.now()}.json`);

  beforeEach(() => {
    sm = new SemanticMemory(testFile);
  });

  it('should store and search entries', async () => {
    const entry = makeEntry({ content: 'TypeScript is a language', tier: 'semantic' });
    await sm.store(entry);

    const results = await sm.search('TypeScript');
    expect(results).toHaveLength(1);
    expect(results[0].content).toBe('TypeScript is a language');
  });

  it('should filter by tags', async () => {
    await sm.store(makeEntry({ content: 'fact A', tags: ['coding'], tier: 'semantic' }));
    await sm.store(makeEntry({ content: 'fact B coding', tags: ['music'], tier: 'semantic' }));

    const results = await sm.search('fact', ['coding']);
    expect(results).toHaveLength(1);
    expect(results[0].content).toBe('fact A');
  });

  it('should delete entries', async () => {
    const entry = makeEntry({ tier: 'semantic' });
    await sm.store(entry);
    await sm.delete(entry.id);
    const retrieved = await sm.retrieve(entry.id);
    expect(retrieved).toBeUndefined();
  });
});

describe('MemoryManager', () => {
  let mm: MemoryManager;

  beforeEach(() => {
    const testDir = join(tmpdir(), `nexus-test-mm-${Date.now()}`);
    const testFile = join(tmpdir(), `nexus-test-mm-facts-${Date.now()}.json`);
    mm = new MemoryManager(
      new WorkingMemory(),
      new EpisodicMemory(testDir),
      new SemanticMemory(testFile),
    );
  });

  it('should remember and recall from working tier', async () => {
    await mm.remember('working memory test', 'working');
    const result = await mm.recall({ q: 'working memory test', tier: 'working' });
    expect(result.entries.length).toBeGreaterThanOrEqual(1);
  });

  it('should remember and recall from episodic tier', async () => {
    await mm.remember('episodic memory test', 'episodic');
    const result = await mm.recall({ q: 'episodic memory test', tier: 'episodic' });
    expect(result.entries.length).toBeGreaterThanOrEqual(1);
  });

  it('should remember and recall from semantic tier', async () => {
    await mm.remember('semantic memory test', 'semantic');
    const result = await mm.recall({ q: 'semantic memory test', tier: 'semantic' });
    expect(result.entries.length).toBeGreaterThanOrEqual(1);
  });

  it('should cross-tier recall', async () => {
    await mm.remember('cross tier recall test', 'working');
    await mm.remember('cross tier recall test', 'semantic');

    const result = await mm.recall({ q: 'cross tier recall test', tier: 'all' });
    expect(result.entries.length).toBeGreaterThanOrEqual(2);
  });

  it('should forget entries', async () => {
    const entry = await mm.remember('forget me', 'working');
    await mm.forget(entry.id);
    const result = await mm.recall({ q: 'forget me', tier: 'working' });
    expect(result.entries).toHaveLength(0);
  });
});
