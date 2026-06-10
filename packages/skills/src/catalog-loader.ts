/**
 * SkillCatalog — Indexes and loads skills from the catalog directory.
 * Each skill is a folder containing a SKILL.md file with YAML frontmatter.
 */

import { readFile, readdir } from 'fs/promises';
import { join, resolve } from 'path';

/** Parsed metadata from SKILL.md frontmatter */
export interface CatalogSkillMeta {
  name: string;
  description: string;
  category?: string;
  risk?: string;
  source?: string;
  date_added?: string;
  dir: string;
  filePath: string;
}

/** A fully loaded skill with its markdown content */
export interface CatalogSkill extends CatalogSkillMeta {
  content: string;
}

/**
 * SkillCatalog — Lazy-loads and searches the skill catalog.
 * Skills are indexed on first use and loaded on demand.
 */
export class SkillCatalog {
  private skills: Map<string, CatalogSkillMeta> = new Map();
  private catalogDir: string;
  private indexed = false;

  /**
   * @param catalogDir - Path to the skills catalog directory
   */
  constructor(catalogDir?: string) {
    this.catalogDir = catalogDir ?? resolve(process.cwd(), 'skills', 'catalog');
  }

  /**
   * Index all SKILL.md files in the catalog directory.
   * Parses YAML frontmatter for metadata without loading full content.
   */
  async index(): Promise<void> {
    if (this.indexed) return;

    let dirs: string[];
    try {
      dirs = await readdir(this.catalogDir, { withFileTypes: true })
        .then(entries => entries.filter(e => e.isDirectory()).map(e => e.name));
    } catch {
      // Catalog directory doesn't exist
      this.indexed = true;
      return;
    }

    for (const dir of dirs) {
      const filePath = join(this.catalogDir, dir, 'SKILL.md');
      try {
        const raw = await readFile(filePath, 'utf-8');
        const meta = this.parseFrontmatter(raw);
        if (meta.name) {
          this.skills.set(meta.name, {
            ...meta,
            dir,
            filePath,
          });
        }
      } catch {
        // Skip skills without SKILL.md
      }
    }

    this.indexed = true;
  }

  /**
   * List all indexed skills
   * @returns Array of skill metadata
   */
  async list(): Promise<CatalogSkillMeta[]> {
    await this.index();
    return Array.from(this.skills.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Search skills by keyword (matches name, description, category)
   * @param query - Search query
   * @param limit - Max results
   * @returns Matching skills
   */
  async search(query: string, limit = 20): Promise<CatalogSkillMeta[]> {
    await this.index();
    const q = query.toLowerCase();
    const results: CatalogSkillMeta[] = [];

    for (const skill of this.skills.values()) {
      if (results.length >= limit) break;
      const haystack = `${skill.name} ${skill.description} ${skill.category ?? ''}`.toLowerCase();
      if (haystack.includes(q)) {
        results.push(skill);
      }
    }

    return results.sort((a, b) => {
      // Exact name match first
      const aExact = a.name.toLowerCase() === q ? 0 : 1;
      const bExact = b.name.toLowerCase() === q ? 0 : 1;
      return aExact - bExact || a.name.localeCompare(b.name);
    });
  }

  /**
   * Load the full content of a specific skill
   * @param name - Skill name (exact match)
   * @returns Full skill with content, or null if not found
   */
  async load(name: string): Promise<CatalogSkill | null> {
    await this.index();
    const meta = this.skills.get(name);
    if (!meta) return null;

    try {
      const content = await readFile(meta.filePath, 'utf-8');
      return { ...meta, content };
    } catch {
      return null;
    }
  }

  /**
   * Get skill count
   * @returns Number of indexed skills
   */
  async count(): Promise<number> {
    await this.index();
    return this.skills.size;
  }

  /**
   * Parse YAML frontmatter from markdown content.
   * Handles --- delimited frontmatter at the top of the file.
   */
  private parseFrontmatter(raw: string): { name: string; description: string; category?: string; risk?: string; source?: string; date_added?: string } {
    const result = { name: '', description: '', category: undefined as string | undefined, risk: undefined as string | undefined, source: undefined as string | undefined, date_added: undefined as string | undefined };

    // Try YAML frontmatter
    const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (fmMatch) {
      const fm = fmMatch[1].replace(/\r\n/g, '\n'); // Normalize line endings
      result.name = this.extractYamlField(fm, 'name') ?? '';
      result.description = this.extractYamlField(fm, 'description') ?? '';
      result.category = this.extractYamlField(fm, 'category');
      result.risk = this.extractYamlField(fm, 'risk');
      result.source = this.extractYamlField(fm, 'source');
      result.date_added = this.extractYamlField(fm, 'date_added');
      return result;
    }

    // Fallback: extract from H1 heading and first paragraph
    const h1Match = raw.match(/^#\s+(.+)$/m);
    if (h1Match) result.name = h1Match[1].trim().toLowerCase().replace(/\s+/g, '-');

    const firstPara = raw.replace(/^---[\s\S]*?---\n?/, '').replace(/^#\s+.+$/m, '').trim().split('\n\n')[0];
    if (firstPara) result.description = firstPara.slice(0, 200);

    return result;
  }

  /**
   * Extract a single field from YAML frontmatter text.
   * Handles single-line values and multi-line folded (>) / literal (|) blocks.
   */
  private extractYamlField(yaml: string, field: string): string | undefined {
    const lines = yaml.split('\n');
    const fieldRegex = new RegExp(`^${field}:\\s*(.*)$`);

    for (let i = 0; i < lines.length; i++) {
      const match = lines[i].match(fieldRegex);
      if (!match) continue;

      const inlineValue = match[1].trim();

      // Quoted single-line value
      const quotedMatch = inlineValue.match(/^["'](.+?)["']$/);
      if (quotedMatch) return quotedMatch[1];

      // Multi-line folded (>) or literal (|) block
      if (inlineValue === '>' || inlineValue === '|' || inlineValue === '>-' || inlineValue === '|-') {
        const multiLines: string[] = [];
        for (let j = i + 1; j < lines.length; j++) {
          // Continuation lines are indented (start with spaces)
          if (lines[j].match(/^\s+/)) {
            multiLines.push(lines[j].trim());
          } else if (lines[j].trim() === '') {
            multiLines.push('');
          } else {
            break; // Next field starts
          }
        }
        const separator = inlineValue.startsWith('|') ? '\n' : ' ';
        return multiLines.join(separator).trim();
      }

      // Plain single-line value
      if (inlineValue) return inlineValue;
    }

    return undefined;
  }
}
