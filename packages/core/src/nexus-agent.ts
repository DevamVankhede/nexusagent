/**
 * NexusAgent — Main entry point class
 * Combines all subsystems into a single agent instance
 */

import EventEmitter from 'eventemitter3';
import { readFile } from 'fs/promises';
import { NexusConfigSchema } from './types.js';
import type { NexusConfig, AgentResult } from './types.js';
import { createProvider } from './providers/provider-factory.js';
import { MemoryManager } from '@nexusagent/memory';
import { MasteryEngine } from '@nexusagent/mastery';
import { GoalDNAEngine } from '@nexusagent/goaldna';
import { SkillRegistry, createDefaultSkills } from '@nexusagent/skills';
import { ReActLoop } from './runtime/react-loop.js';

export class NexusAgent {
  private loop: ReActLoop;
  public readonly masteryEngine: MasteryEngine;
  public readonly goalDNAEngine: GoalDNAEngine;
  public readonly memoryManager: MemoryManager;
  public readonly bus: EventEmitter;
  public readonly skillRegistry: SkillRegistry;

  /**
   * Create a NexusAgent instance
   * @param config - NexusConfig
   */
  constructor(config: NexusConfig) {
    this.bus = new EventEmitter();
    const llm = createProvider(config);
    this.memoryManager = MemoryManager.create(config);
    this.masteryEngine = MasteryEngine.create(llm, this.bus, config);
    this.goalDNAEngine = GoalDNAEngine.create(llm);

    this.skillRegistry = new SkillRegistry();
    createDefaultSkills(
      config, this.bus, this.memoryManager,
      this.masteryEngine, this.goalDNAEngine, llm,
    ).forEach(s => this.skillRegistry.register(s));

    this.loop = new ReActLoop(
      llm, this.skillRegistry, this.goalDNAEngine,
      this.memoryManager, this.bus, config,
    );
  }

  /**
   * Run the agent with a user input
   * @param input - User text input
   * @param onChunk - Optional streaming callback
   * @returns AgentResult with output and execution details
   */
  async run(input: string, onChunk?: (chunk: string) => void): Promise<AgentResult> {
    return this.loop.run(input, onChunk);
  }

  /**
   * Create a NexusAgent from a config file
   * @param configPath - Path to nexus.config.json
   * @returns NexusAgent instance
   */
  static async fromConfig(configPath?: string): Promise<NexusAgent> {
    const path = configPath ?? './nexus.config.json';
    const raw = await readFile(path, 'utf-8');
    const config = NexusConfigSchema.parse(JSON.parse(raw));
    return new NexusAgent(config);
  }
}
