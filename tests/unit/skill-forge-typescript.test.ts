/**
 * Tests for Upgrade #13 — SkillForgeSkill generates TypeScript skill classes
 *
 * Place at: tests/unit/skill-forge-typescript.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { EventEmitter } from 'eventemitter3';
import { SkillForgeSkill } from '../../packages/skills/src/skills/skill-forge';
import type { ILLMClient, NexusConfig, SkillInput, LLMMessage, LLMOptions } from '../../packages/core/src/types';

class StubLLM implements ILLMClient {
  constructor(private response: string) {}
  async complete(_messages: LLMMessage[], _options?: LLMOptions): Promise<string> {
    return this.response;
  }
  async stream(): Promise<void> { throw new Error('not implemented'); }
  getModel(): string { return 'stub'; }
  getProvider(): string { return 'stub'; }
}

const SAMPLE_SKILL_CODE = `import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class WeatherCheckSkill extends BaseSkill {
  name = 'weather_check';
  description = 'Check the current weather for a city';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    if (!input.context.city) return { valid: false, errors: ['city is required'] };
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const start = Date.now();
    try {
      return { success: true, output: { city: input.context.city, temp: 72 }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    } catch (e: unknown) {
      return { success: false, output: null, error: (e as Error).message, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    }
  }
}`;

function makeInput(description: string): SkillInput {
  return { task: description, context: {}, config: { provider: 'anthropic' } as NexusConfig };
}

describe('SkillForgeSkill — generates TypeScript skill files', () => {
  let bus: EventEmitter;
  let workDir: string;
  let originalCwd: string;

  beforeEach(() => {
    bus = new EventEmitter();
    workDir = mkdtempSync(join(tmpdir(), 'nexus-forge-'));
    originalCwd = process.cwd();
    process.chdir(workDir);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(workDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('rejects an empty skill description', () => {
    const llm = new StubLLM('');
    const skill = new SkillForgeSkill(bus, {} as NexusConfig, llm);
    const result = skill.validate(makeInput('   '));
    expect(result.valid).toBe(false);
  });

  it('writes both a .ts file and a .md file to .nexus/skills/', async () => {
    const llm = new StubLLM(SAMPLE_SKILL_CODE);
    const skill = new SkillForgeSkill(bus, {} as NexusConfig, llm);

    const result = await skill.execute(makeInput('a skill that checks the weather for a city'));

    expect(result.success).toBe(true);
    const output = result.output as { skill_name: string; class_name: string; ts_path: string; md_path: string };

    expect(output.skill_name).toBe('weather_check');
    expect(output.class_name).toBe('WeatherCheckSkill');
    expect(existsSync(output.ts_path)).toBe(true);
    expect(existsSync(output.md_path)).toBe(true);
    expect(output.ts_path.endsWith('.ts')).toBe(true);
    expect(output.md_path.endsWith('.md')).toBe(true);
  });

  it('the generated .ts file contains a class extending BaseSkill', async () => {
    const llm = new StubLLM(SAMPLE_SKILL_CODE);
    const skill = new SkillForgeSkill(bus, {} as NexusConfig, llm);

    const result = await skill.execute(makeInput('weather skill'));
    const output = result.output as { ts_path: string };

    const content = readFileSync(output.ts_path, 'utf-8');
    expect(content).toContain('extends BaseSkill');
    expect(content).toContain('executeInternal');
    expect(content).toContain('validate');
    expect(content).toContain("name = 'weather_check'");
  });

  it('strips markdown code fences if the LLM wraps the response in ```typescript', async () => {
    const fenced = '```typescript\n' + SAMPLE_SKILL_CODE + '\n```';
    const llm = new StubLLM(fenced);
    const skill = new SkillForgeSkill(bus, {} as NexusConfig, llm);

    const result = await skill.execute(makeInput('weather skill'));
    const output = result.output as { ts_path: string };
    const content = readFileSync(output.ts_path, 'utf-8');

    expect(content).not.toContain('```');
    expect(content).toContain('export class WeatherCheckSkill');
  });

  it('the generated .md file references the original description', async () => {
    const llm = new StubLLM(SAMPLE_SKILL_CODE);
    const skill = new SkillForgeSkill(bus, {} as NexusConfig, llm);

    const description = 'a skill that checks the weather for a given city name';
    const result = await skill.execute(makeInput(description));
    const output = result.output as { md_path: string };

    const mdContent = readFileSync(output.md_path, 'utf-8');
    expect(mdContent).toContain('generated: true');
    expect(mdContent).toContain(description);
  });

  it('falls back to a generated name when the LLM response has no class/name match', async () => {
    const garbage = 'function notASkill() { return 42; }';
    const llm = new StubLLM(garbage);
    const skill = new SkillForgeSkill(bus, {} as NexusConfig, llm);

    const result = await skill.execute(makeInput('something weird'));
    expect(result.success).toBe(true);
    const output = result.output as { skill_name: string; class_name: string };

    expect(output.skill_name).toMatch(/^forged_\d+$/);
    expect(output.class_name).toMatch(/^ForgedSkill\d+$/);
  });

  it('returns success:false with an error if the LLM call throws', async () => {
    class ThrowingLLM implements ILLMClient {
      async complete(): Promise<string> { throw new Error('LLM unavailable'); }
      async stream(): Promise<void> { throw new Error('not implemented'); }
      getModel(): string { return 'x'; }
      getProvider(): string { return 'x'; }
    }
    const skill = new SkillForgeSkill(bus, {} as NexusConfig, new ThrowingLLM());
    const result = await skill.execute(makeInput('weather skill'));

    expect(result.success).toBe(false);
    expect(result.error).toContain('LLM unavailable');
  });
});
