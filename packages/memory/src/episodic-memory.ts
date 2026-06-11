/**
 * EpisodicMemory — SQLite-backed episode store with FTS5 full-text search
 */
import Database from 'better-sqlite3';
import { mkdirSync, existsSync, readdirSync, readFileSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import type { MemoryEntry } from '@nexusagent/core';

const DEFAULT_DB = '.nexus/memory/episodes.db';

export class EpisodicMemory {
  private db: Database.Database;

  constructor(dbPath: string = DEFAULT_DB) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS episodes (
        id TEXT PRIMARY KEY,
        tier TEXT NOT NULL,
        content TEXT NOT NULL,
        tags TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS episodes_fts
        USING fts5(id UNINDEXED, content, tags, tokenize='porter ascii');
    `);

    // Migrate old JSON memories if they exist
    const oldJsonDir = '.nexus/memory/episodes';
    if (existsSync(oldJsonDir)) {
      try {
        const files = readdirSync(oldJsonDir).filter(f => f.endsWith('.json'));
        if (files.length > 0) {
          console.log(`[EpisodicMemory] Migrating ${files.length} legacy JSON memories to SQLite...`);
          const insert = this.db.prepare(`
            INSERT OR REPLACE INTO episodes (id, tier, content, tags, source, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `);
          const insertFts = this.db.prepare(`
            INSERT OR REPLACE INTO episodes_fts (id, content, tags) VALUES (?, ?, ?)
          `);
          
          for (const file of files) {
            try {
              const filePath = join(oldJsonDir, file);
              const raw = readFileSync(filePath, 'utf-8');
              const entry = JSON.parse(raw) as MemoryEntry;
              const tagsStr = JSON.stringify(entry.tags);
              
              const runInsert = this.db.transaction(() => {
                insert.run(entry.id, entry.tier, entry.content, tagsStr, entry.source, entry.created_at, entry.expires_at ?? null);
                insertFts.run(entry.id, entry.content, tagsStr);
              });
              runInsert();
              
              unlinkSync(filePath); // Delete JSON to prevent double migration
            } catch (err) {
              console.error(`[EpisodicMemory] Failed migrating memory file ${file}:`, err);
            }
          }
        }
      } catch (err) {
        console.error('[EpisodicMemory] Migration failed:', err);
      }
    }
  }

  async store(entry: MemoryEntry): Promise<void> {
    const insert = this.db.prepare(`
      INSERT OR REPLACE INTO episodes (id, tier, content, tags, source, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const deleteFts = this.db.prepare('DELETE FROM episodes_fts WHERE id = ?');
    const insertFts = this.db.prepare(`
      INSERT INTO episodes_fts (id, content, tags) VALUES (?, ?, ?)
    `);
    const tagsStr = JSON.stringify(entry.tags);
    const run = this.db.transaction(() => {
      insert.run(entry.id, entry.tier, entry.content, tagsStr, entry.source, entry.created_at, entry.expires_at ?? null);
      deleteFts.run(entry.id);
      insertFts.run(entry.id, entry.content, tagsStr);
    });
    run();
  }

  async search(q: string, limit: number = 20): Promise<MemoryEntry[]> {
    const escaped = q.replace(/[^a-zA-Z0-9\s]/g, '').trim();
    if (!escaped) {
      return [];
    }
    const rows = this.db.prepare(`
      SELECT e.* FROM episodes e
      JOIN episodes_fts f ON e.id = f.id
      WHERE episodes_fts MATCH '${escaped}*'
      ORDER BY rank
      LIMIT ?
    `).all(limit) as Record<string, unknown>[];
    return rows.map(r => ({
      id: r.id as string,
      tier: r.tier as 'episodic',
      content: r.content as string,
      tags: JSON.parse(r.tags as string),
      source: r.source as string,
      created_at: r.created_at as string,
      expires_at: r.expires_at as string | undefined,
    }));
  }

  async retrieve(id: string): Promise<MemoryEntry | undefined> {
    const row = this.db.prepare('SELECT * FROM episodes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) return undefined;
    const result: MemoryEntry = {
      id: row.id as string,
      tier: row.tier as 'episodic',
      content: row.content as string,
      tags: JSON.parse(row.tags as string),
      source: row.source as string,
      created_at: row.created_at as string,
    };
    if (row.expires_at) result.expires_at = row.expires_at as string;
    return result;
  }

  async delete(id: string): Promise<void> {
    this.db.prepare('DELETE FROM episodes WHERE id = ?').run(id);
    this.db.prepare('DELETE FROM episodes_fts WHERE id = ?').run(id);
  }

  /** Close the database connection (for cleanup/testing) */
  close(): void {
    this.db.close();
  }
}
