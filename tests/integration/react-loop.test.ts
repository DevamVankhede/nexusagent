import { describe, it, expect, vi, beforeEach } from 'vitest';
import EventEmitter from 'eventemitter3';
import { ReActLoop } from '../../packages/core/src/runtime/react-loop';
import { SkillRegistry } from '../../packages/skills/src/index';
import { GoalDNAEngine } from '../../packages/goaldna/src/goaldna-engine';
import { GoalParser } from '../../packages/goaldna/src/goal-parser';
import { GoalDecomposer } from '../../packages/goaldna/src/goal-decomposer';
import { RiskAnalyzer } from '../../packages/goaldna/src/risk-analyzer';
import { AuditTrail } from '../../packages/goaldna/src/audit-trail';
import { GoalStore } from '../../packages/goaldna/src/goal-store';
import { MemoryManager } from '../../packages/memory/src/memory-manager';
import { WorkingMemory } from '../../packages/memory/src/working-memory';
import { EpisodicMemory } from '../../packages/memory/src/episodic-memory';
import { SemanticMemory } from '../../packages/memory/src/semantic-memory';
import type { ILLMClient, ISkill, SkillInput, SkillResult, ValidationResult, NexusConfig } from '../../packages/core/src/types';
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
};

class MockSkill implements ISkill {
  name = 'mock_skill';
  description = 'A mock skill for testing';
  version = '1.0.0';
  callCount = 0;

  validate(_input: SkillInput): ValidationResult {
    return { valid: true, errors: [] };
  }

  async execute(input: SkillInput): Promise<SkillResult> {
    this.callCount++;
    return {
      success: true,
      output: { result: `mock result for: ${input.task}` },
      duration_ms: 10,
      skill_name: this.name,
      timestamp: new Date().toISOString(),
    };
  }
}

function createMockLLM(responses: string[]): ILLMClient {
  let callIndex = 0;
  return {
    complete: vi.fn().mockImplementation(() => {
      const response = responses[callIndex] ?? responses[responses.length - 1];
      callIndex++;
      return Promise.resolve(response);
    }),
    stream: vi.fn().mockResolvedValue(undefined),
    getModel: () => 'test-model',
    getProvider: () => 'test',
  };
}

function createTestLoop(llm: ILLMClient, registry: SkillRegistry) {
  const bus = new EventEmitter();
  const goalStore = new GoalStore(join(tmpdir(), `nexus-react-${Date.now()}`));
  const goaldna = new GoalDNAEngine(
    new GoalParser(llm),
    new GoalDecomposer(llm),
    new RiskAnalyzer(),
    new AuditTrail(),
    goalStore,
  );
  const memory = new MemoryManager(
    new WorkingMemory(),
    new EpisodicMemory(join(tmpdir(), `nexus-ep-${Date.now()}`)),
    new SemanticMemory(join(tmpdir(), `nexus-sem-${Date.now()}.json`)),
  );

  return new ReActLoop(llm, registry, goaldna, memory, bus, mockConfig);
}

describe('ReActLoop', () => {
  it('should complete a single-iteration task with a direct answer', async () => {
    const llm = createMockLLM([
      // GoalParser response
      JSON.stringify({ intent: 'Simple question', success_criteria: ['Answered'], constraints: [], complexity_score: 1 }),
      // GoalDecomposer response
      JSON.stringify({ title: 'Answer', description: 'Answer the question', children: [], is_risk_node: false, confidence_required: 50, success_criteria: 'Done' }),
      // Main loop response — direct answer
      '<answer>The answer is 4.</answer>',
    ]);

    const registry = new SkillRegistry();
    registry.register(new MockSkill());
    const loop = createTestLoop(llm, registry);

    const result = await loop.run('What is 2 + 2?');
    expect(result.success).toBe(true);
    expect(result.output).toBe('The answer is 4.');
    expect(result.skill_calls).toHaveLength(0);
  });

  it('should chain skills in multi-iteration task', async () => {
    const llm = createMockLLM([
      // GoalParser
      JSON.stringify({ intent: 'Search and process', success_criteria: ['Done'], constraints: [], complexity_score: 5 }),
      // GoalDecomposer
      JSON.stringify({ title: 'Search', description: 'Search then process', children: [], is_risk_node: false, confidence_required: 50, success_criteria: 'Done' }),
      // Iteration 1: use a skill
      '<think>I need to use mock_skill</think><act skill="mock_skill">{"task": "do something"}</act>',
      // Iteration 2: final answer
      '<answer>Done processing.</answer>',
    ]);

    const registry = new SkillRegistry();
    const mockSkill = new MockSkill();
    registry.register(mockSkill);
    const loop = createTestLoop(llm, registry);

    const result = await loop.run('Search and process data');
    expect(result.success).toBe(true);
    expect(result.skill_calls).toHaveLength(1);
    expect(result.skill_calls[0].skill).toBe('mock_skill');
  });

  it('should handle failed skill gracefully and continue', async () => {
    class FailSkill implements ISkill {
      name = 'fail_skill';
      description = 'Always fails';
      version = '1.0.0';
      validate(): ValidationResult { return { valid: true, errors: [] }; }
      async execute(input: SkillInput): Promise<SkillResult> {
        return { success: false, output: null, error: 'Intentional failure', duration_ms: 5, skill_name: this.name, timestamp: new Date().toISOString() };
      }
    }

    const llm = createMockLLM([
      // GoalParser
      JSON.stringify({ intent: 'Test failure', success_criteria: ['Done'], constraints: [], complexity_score: 3 }),
      // GoalDecomposer
      JSON.stringify({ title: 'Test', description: 'Test failure handling', children: [], is_risk_node: false, confidence_required: 50, success_criteria: 'Done' }),
      // Iteration 1: call failing skill
      '<act skill="fail_skill">{"task": "try"}</act>',
      // Iteration 2: give answer despite failure
      '<answer>Handled the failure gracefully.</answer>',
    ]);

    const registry = new SkillRegistry();
    registry.register(new FailSkill());
    const loop = createTestLoop(llm, registry);

    const result = await loop.run('Test failure handling');
    expect(result.success).toBe(true);
    expect(result.skill_calls).toHaveLength(1);
    expect(result.skill_calls[0].success).toBe(false);
  });

  it('should handle unknown skill gracefully', async () => {
    const llm = createMockLLM([
      JSON.stringify({ intent: 'Test', success_criteria: ['Done'], constraints: [], complexity_score: 2 }),
      JSON.stringify({ title: 'Test', description: 'Test', children: [], is_risk_node: false, confidence_required: 50, success_criteria: 'Done' }),
      '<act skill="nonexistent_skill">{"task": "try"}</act>',
      '<answer>Fallback answer.</answer>',
    ]);

    const registry = new SkillRegistry();
    const loop = createTestLoop(llm, registry);

    const result = await loop.run('Test unknown skill');
    expect(result.success).toBe(true);
    expect(result.output).toBe('Fallback answer.');
  });
});
