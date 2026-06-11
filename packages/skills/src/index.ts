/**
 * Skills module — Skill registry and all built-in skills
 */

import type { EventEmitter } from 'eventemitter3';
import type { ISkill, NexusConfig, ILLMClient } from '@nexusagent/core';
import type { MemoryManager } from '@nexusagent/memory';
import type { MasteryEngine } from '@nexusagent/mastery';
import type { GoalDNAEngine } from '@nexusagent/goaldna';
import { WebSearchSkill } from './skills/web-search.js';
import { FileOpsSkill } from './skills/file-ops.js';
import { CodeExecSkill } from './skills/code-exec.js';
import { MemoryRecallSkill } from './skills/memory-recall.js';
import { ApiCallSkill } from './skills/api-call.js';
import { MasteryAuditSkill } from './skills/mastery-audit.js';
import { GoalExplainSkill } from './skills/goal-explain.js';
import { SkillForgeSkill } from './skills/skill-forge.js';
import { BrowserSkill } from './skills/browser.js';
import { EmailSkill } from './skills/email.js';
import { ShellSkill } from './skills/shell.js';
import { DateTimeSkill } from './skills/date-time.js';
import { RememberSkill } from './skills/remember.js';
import { WebScrapeSkill } from './skills/web-scrape.js';
import { DelegateSkill } from './skills/delegate.js';
import { VisionSkill } from './skills/vision.js';
import { McpToolSkill } from './skills/mcp-tool.js';

export { BaseSkill } from './base-skill.js';
export { SkillCatalog } from './catalog-loader.js';
export type { CatalogSkillMeta, CatalogSkill } from './catalog-loader.js';
export { WebSearchSkill } from './skills/web-search.js';
export { FileOpsSkill } from './skills/file-ops.js';
export { CodeExecSkill } from './skills/code-exec.js';
export { MemoryRecallSkill } from './skills/memory-recall.js';
export { ApiCallSkill } from './skills/api-call.js';
export { MasteryAuditSkill } from './skills/mastery-audit.js';
export { GoalExplainSkill } from './skills/goal-explain.js';
export { SkillForgeSkill } from './skills/skill-forge.js';
export { BrowserSkill } from './skills/browser.js';
export { EmailSkill } from './skills/email.js';
export { ShellSkill } from './skills/shell.js';
export { DateTimeSkill } from './skills/date-time.js';
export { RememberSkill } from './skills/remember.js';
export { WebScrapeSkill } from './skills/web-scrape.js';
export { DelegateSkill } from './skills/delegate.js';
export { VisionSkill } from './skills/vision.js';
export { McpToolSkill } from './skills/mcp-tool.js';

/**
 * SkillRegistry — Central registry for all skills
 */
export class SkillRegistry {
  private skills: Map<string, ISkill> = new Map();

  /**
   * Register a skill
   * @param skill - The skill to register
   */
  register(skill: ISkill): void {
    this.skills.set(skill.name, skill);
  }

  /**
   * Get a skill by name
   * @param name - Skill name
   * @returns The skill or undefined
   */
  get(name: string): ISkill | undefined {
    return this.skills.get(name);
  }

  /**
   * List all registered skills
   * @returns Array of skills
   */
  list(): ISkill[] {
    return Array.from(this.skills.values());
  }

  /**
   * Get the full skill map
   * @returns Map of skill name to skill
   */
  getAll(): Map<string, ISkill> {
    return this.skills;
  }
}

/**
 * Create all default built-in skills
 * @param config - NexusConfig
 * @param bus - Event emitter
 * @param memory - MemoryManager
 * @param mastery - MasteryEngine
 * @param goaldna - GoalDNAEngine
 * @param llm - LLM client
 * @returns Array of all built-in skills
 */
export function createDefaultSkills(
  config: NexusConfig,
  bus: EventEmitter,
  memory: MemoryManager,
  mastery: MasteryEngine,
  goaldna: GoalDNAEngine,
  llm: ILLMClient,
): ISkill[] {
  return [
    new WebSearchSkill(bus, config),
    new FileOpsSkill(bus, config),
    new CodeExecSkill(bus, config),
    new MemoryRecallSkill(bus, config, memory),
    new ApiCallSkill(bus, config),
    new MasteryAuditSkill(bus, config, mastery),
    new GoalExplainSkill(bus, config, goaldna),
    new SkillForgeSkill(bus, config, llm),
    new BrowserSkill(bus, config),
    new EmailSkill(bus, config),
    new ShellSkill(bus, config),
    new DateTimeSkill(bus, config),
    new RememberSkill(bus, config, memory),
    new WebScrapeSkill(bus, config),
    new DelegateSkill(bus, config, llm),
    new VisionSkill(bus, config, llm),
    new McpToolSkill(bus, config),
  ];
}
