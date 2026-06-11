import { describe, it, expect, vi, beforeEach } from 'vitest';
import EventEmitter from 'eventemitter3';
import { FileOpsSkill } from '../../packages/skills/src/skills/file-ops';
import { CodeExecSkill } from '../../packages/skills/src/skills/code-exec';
import { WebSearchSkill } from '../../packages/skills/src/skills/web-search';
import { DateTimeSkill } from '../../packages/skills/src/skills/date-time';
import { MasteryAuditSkill } from '../../packages/skills/src/skills/mastery-audit';
import { SkillForgeSkill } from '../../packages/skills/src/skills/skill-forge';
import { MasteryEngine } from '../../packages/mastery/src/mastery-engine';
import { MasteryStore } from '../../packages/mastery/src/mastery-store';
import { ConfidenceScorer } from '../../packages/mastery/src/confidence-scorer';
import { ThresholdWatcher } from '../../packages/mastery/src/threshold-watcher';
import { InstructionRewriter } from '../../packages/mastery/src/instruction-rewriter';
import { ReportGenerator } from '../../packages/mastery/src/report-generator';
import type { NexusConfig, ILLMClient, SkillInput } from '../../packages/core/src/types';
import { writeFile, unlink } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

const mockConfig: NexusConfig = {
  provider: 'anthropic',
  apiKey: 'test-key',
  model: 'test-model',
  masteryEngine: true,
  masteryThreshold: 60,
  goalDNA: true,
  memory: 'persistent',
  channels: ['cli'],
  gateway: { port: 7432, host: 'localhost', auth: false },
  slack: { enabled: false, botToken: '', appToken: '' },
  telegram: { enabled: false, botToken: '' },
  logging: { level: 'info', file: '.nexus/nexus.log' },
  maxIterations: 15,
  maxTokens: 2048,
};

function createMockLLM(): ILLMClient {
  return {
    complete: vi.fn().mockResolvedValue('Generated skill content'),
    stream: vi.fn().mockResolvedValue(undefined),
    getModel: () => 'test',
    getProvider: () => 'test',
  };
}

describe('FileOpsSkill', () => {
  let bus: EventEmitter;
  let skill: FileOpsSkill;

  beforeEach(() => {
    bus = new EventEmitter();
    skill = new FileOpsSkill(bus, mockConfig);
  });

  it('should write and read a file', async () => {
    const testFileName = `nexus-fileops-${Date.now()}.txt`;
    const fullTestPath = join(process.cwd(), testFileName);
    const input: SkillInput = {
      task: 'write file',
      context: { operation: 'write', path: testFileName, content: 'hello nexus' },
      config: mockConfig,
    };

    const writeResult = await skill.execute(input);
    expect(writeResult.success).toBe(true);

    const readInput: SkillInput = {
      task: 'read file',
      context: { operation: 'read', path: testFileName },
      config: mockConfig,
    };

    const readResult = await skill.execute(readInput);
    expect(readResult.success).toBe(true);
    expect((readResult.output as Record<string, string>).content).toBe('hello nexus');

    // Clean up
    await unlink(fullTestPath);
  });

  it('should delete a file', async () => {
    const testFileName = `nexus-delete-${Date.now()}.txt`;
    const fullTestPath = join(process.cwd(), testFileName);
    await writeFile(fullTestPath, 'temp', 'utf-8');

    const input: SkillInput = {
      task: 'delete',
      context: { operation: 'delete', path: testFileName },
      config: mockConfig,
    };

    const result = await skill.execute(input);
    expect(result.success).toBe(true);
  });

  it('should validate required fields', async () => {
    const input: SkillInput = {
      task: 'invalid',
      context: {},
      config: mockConfig,
    };

    const result = await skill.execute(input);
    expect(result.success).toBe(false);
    expect(result.error).toContain('operation is required');
  });
});

describe('CodeExecSkill', () => {
  let bus: EventEmitter;
  let skill: CodeExecSkill;

  beforeEach(() => {
    bus = new EventEmitter();
    skill = new CodeExecSkill(bus, mockConfig);
  });

  it('should execute simple JavaScript and capture stdout', async () => {
    const input: SkillInput = {
      task: 'run code',
      context: { runtime: 'node', code: 'console.log("hello from nexus")' },
      config: mockConfig,
    };

    const result = await skill.execute(input);
    expect(result.success).toBe(true);
    const output = result.output as { stdout: string };
    expect(output.stdout).toContain('hello from nexus');
  });

  it('should reject dangerous commands', async () => {
    const input: SkillInput = {
      task: 'dangerous',
      context: { runtime: 'bash', code: 'rm -rf /' },
      config: mockConfig,
    };

    const result = await skill.execute(input);
    expect(result.success).toBe(false);
    expect(result.error).toContain('Dangerous code pattern');
  });
});

describe('WebSearchSkill', () => {
  let bus: EventEmitter;
  let skill: WebSearchSkill;

  beforeEach(() => {
    bus = new EventEmitter();
    skill = new WebSearchSkill(bus, mockConfig);
  });

  it('should validate empty query', async () => {
    const input: SkillInput = { task: '', context: {}, config: mockConfig };
    const result = await skill.execute(input);
    expect(result.success).toBe(false);
    expect(result.error).toContain('empty');
  });

  it('should return results (may be empty from DuckDuckGo)', async () => {
    const input: SkillInput = { task: 'TypeScript programming', context: {}, config: mockConfig };
    const result = await skill.execute(input);
    // DuckDuckGo may or may not return results for all queries
    expect(result.success).toBe(true);
  });
});

describe('DateTimeSkill', () => {
  let bus: EventEmitter;
  let skill: DateTimeSkill;

  beforeEach(() => {
    bus = new EventEmitter();
    skill = new DateTimeSkill(bus, mockConfig);
  });

  it('should return current time for "now" operation', async () => {
    const input: SkillInput = {
      task: 'current time',
      context: { operation: 'now' },
      config: mockConfig,
    };

    const result = await skill.execute(input);
    expect(result.success).toBe(true);
    const output = result.output as { iso: string; unix: number };
    expect(output.iso).toBeDefined();
    expect(output.unix).toBeGreaterThan(0);
  });

  it('should parse a date', async () => {
    const input: SkillInput = {
      task: 'parse date',
      context: { operation: 'parse', date: '2024-01-15' },
      config: mockConfig,
    };

    const result = await skill.execute(input);
    expect(result.success).toBe(true);
    const output = result.output as { year: number };
    expect(output.year).toBe(2024);
  });
});

describe('MasteryAuditSkill', () => {
  let bus: EventEmitter;
  let engine: MasteryEngine;

  beforeEach(async () => {
    bus = new EventEmitter();
    const testFile = join(tmpdir(), `nexus-audit-test-${Date.now()}.json`);
    const store = new MasteryStore(testFile);
    const scorer = new ConfidenceScorer();
    const watcher = new ThresholdWatcher(bus, 60);
    const rewriter = new InstructionRewriter(createMockLLM());
    const reportGen = new ReportGenerator();
    engine = new MasteryEngine(store, scorer, watcher, rewriter, reportGen, bus);
  });

  it('should return skill records', async () => {
    await engine.setConfidence('test_skill', 80);

    const skill = new MasteryAuditSkill(bus, mockConfig, engine);
    const input: SkillInput = {
      task: 'audit',
      context: {},
      config: mockConfig,
    };

    const result = await skill.execute(input);
    expect(result.success).toBe(true);
    const output = result.output as { skills: Array<{ name: string }> };
    expect(output.skills.length).toBeGreaterThanOrEqual(1);
  });
});

describe('SkillForgeSkill', () => {
  it('should create a skill markdown file', async () => {
    const bus = new EventEmitter();
    const llm = createMockLLM();
    (llm.complete as ReturnType<typeof vi.fn>).mockResolvedValue(
      `import type { EventEmitter } from 'eventemitter3';\nimport { BaseSkill } from '../base-skill.js';\n\nexport class MyNewSkillSkill extends BaseSkill {\n  name = 'my-new-skill';\n  description = 'A generated skill';\n\n  async executeInternal(input: any) {\n    return { success: true, output: { result: 'My New Skill' } };\n  }\n}`
    );

    const skill = new SkillForgeSkill(bus, mockConfig, llm);
    const input: SkillInput = {
      task: 'Create a skill that calculates fibonacci numbers',
      context: {},
      config: mockConfig,
    };

    const result = await skill.execute(input);
    expect(result.success).toBe(true);
    const output = result.output as { skill_name: string; code: string };
    expect(output.skill_name).toBe('my-new-skill');
    expect(output.code).toContain('MyNewSkillSkill');
  });
});
