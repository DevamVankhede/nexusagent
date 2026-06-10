import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GoalParser } from '../../packages/goaldna/src/goal-parser';
import { GoalDecomposer } from '../../packages/goaldna/src/goal-decomposer';
import { RiskAnalyzer } from '../../packages/goaldna/src/risk-analyzer';
import { AuditTrail } from '../../packages/goaldna/src/audit-trail';
import { GoalStore } from '../../packages/goaldna/src/goal-store';
import { GoalDNAEngine } from '../../packages/goaldna/src/goaldna-engine';
import type { ILLMClient, GoalNode, GoalDNA, NexusConfig } from '../../packages/core/src/types';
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

function createMockLLM(): ILLMClient {
  return {
    complete: vi.fn().mockImplementation((_messages: unknown[]) => {
      const content = JSON.stringify(_messages[_messages.length - 1] as { content: string });
      // Return different responses based on context
      if (content.includes('goal parser') || content.includes('extract a structured goal')) {
        return Promise.resolve(JSON.stringify({
          intent: 'Test goal',
          success_criteria: ['Task completed'],
          constraints: [],
          complexity_score: 5,
        }));
      }
      // Goal decomposer
      return Promise.resolve(JSON.stringify({
        title: 'Root Goal',
        description: 'The main goal',
        tool_required: null,
        confidence_required: 70,
        is_risk_node: false,
        risk_reason: null,
        success_criteria: 'Goal achieved',
        children: [
          {
            title: 'Sub Goal 1',
            description: 'First sub-goal using external api call',
            tool_required: 'web_search',
            confidence_required: 60,
            is_risk_node: false,
            risk_reason: null,
            success_criteria: 'Sub-goal 1 done',
            children: [],
          },
          {
            title: 'Sub Goal 2',
            description: 'Second sub-goal',
            tool_required: null,
            confidence_required: 80,
            is_risk_node: false,
            risk_reason: null,
            success_criteria: 'Sub-goal 2 done',
            children: [],
          },
        ],
      }));
    }),
    stream: vi.fn().mockResolvedValue(undefined),
    getModel: () => 'test-model',
    getProvider: () => 'test',
  };
}

describe('GoalParser', () => {
  it('should produce a valid GoalObject from raw input', async () => {
    const llm = createMockLLM();
    const parser = new GoalParser(llm);
    const result = await parser.parse('Search the web for TypeScript tutorials', mockConfig);

    expect(result.intent).toBeDefined();
    expect(result.success_criteria.length).toBeGreaterThanOrEqual(1);
    expect(result.complexity_score).toBeGreaterThanOrEqual(1);
    expect(result.complexity_score).toBeLessThanOrEqual(10);
  });

  it('should fallback on LLM failure', async () => {
    const llm: ILLMClient = {
      complete: vi.fn().mockRejectedValue(new Error('API down')),
      stream: vi.fn().mockResolvedValue(undefined),
      getModel: () => 'test',
      getProvider: () => 'test',
    };
    const parser = new GoalParser(llm);
    const result = await parser.parse('test input', mockConfig);

    expect(result.intent).toBe('test input');
    expect(result.success_criteria).toContain('Task completed successfully');
  });
});

describe('GoalDecomposer', () => {
  it('should produce a tree with at least 2 levels for complex inputs', async () => {
    const llm = createMockLLM();
    const decomposer = new GoalDecomposer(llm);
    const goal = {
      intent: 'Build a web application',
      success_criteria: ['App running', 'Tests pass'],
      constraints: [],
      complexity_score: 7,
    };

    const root = await decomposer.decompose(goal);
    expect(root.children.length).toBeGreaterThanOrEqual(1);
    expect(root.id).toBeDefined();
    expect(root.title).toBeDefined();
  });
});

describe('RiskAnalyzer', () => {
  it('should flag nodes with "external" or "api" in description', () => {
    const analyzer = new RiskAnalyzer();
    const root: GoalNode = {
      id: '1',
      title: 'Root',
      description: 'Root goal',
      children: [
        {
          id: '2',
          title: 'API Call',
          description: 'Call an external api to fetch data',
          children: [],
          is_risk_node: false,
          status: 'pending',
          success_criteria: 'Data fetched',
        },
        {
          id: '3',
          title: 'Safe Step',
          description: 'Process data locally',
          children: [],
          is_risk_node: false,
          status: 'pending',
          success_criteria: 'Data processed',
        },
      ],
      is_risk_node: false,
      status: 'pending',
      success_criteria: 'Done',
    };

    const riskIds = analyzer.analyze(root);
    expect(riskIds).toContain('2');
    expect(riskIds).not.toContain('3');
  });

  it('should flag nodes with more than 3 children', () => {
    const analyzer = new RiskAnalyzer();
    const root: GoalNode = {
      id: '1',
      title: 'Complex',
      description: 'Complex task',
      children: [
        { id: 'a', title: 'A', description: 'A', children: [], is_risk_node: false, status: 'pending', success_criteria: 'Done' },
        { id: 'b', title: 'B', description: 'B', children: [], is_risk_node: false, status: 'pending', success_criteria: 'Done' },
        { id: 'c', title: 'C', description: 'C', children: [], is_risk_node: false, status: 'pending', success_criteria: 'Done' },
        { id: 'd', title: 'D', description: 'D', children: [], is_risk_node: false, status: 'pending', success_criteria: 'Done' },
      ],
      is_risk_node: false,
      status: 'pending',
      success_criteria: 'Done',
    };

    const riskIds = analyzer.analyze(root);
    expect(riskIds).toContain('1');
  });
});

describe('AuditTrail', () => {
  it('should generate a non-empty narrative string', () => {
    const trail = new AuditTrail();
    const dna: GoalDNA = {
      id: '1',
      raw_input: 'test',
      intent: 'Test goal',
      success_criteria: ['Done'],
      constraints: [],
      complexity_score: 3,
      root: { id: 'r', title: 'Root', description: 'Root', children: [], is_risk_node: false, status: 'pending', success_criteria: 'Done' },
      dependency_graph: {},
      risk_nodes: [],
      execution_log: [
        { timestamp: new Date().toISOString(), node_id: 'r', action: 'searched the web', result: 'Found 5 results', explanation: 'Needed web data' },
        { timestamp: new Date().toISOString(), node_id: 'r', action: 'processed results', result: 'Extracted key info', explanation: 'Needed to parse data' },
      ],
      audit_trail: '',
      created_at: new Date().toISOString(),
      status: 'complete',
    };

    const narrative = trail.generate(dna);
    expect(narrative.length).toBeGreaterThan(0);
    expect(narrative).toContain('searched the web');
    expect(narrative).toContain('processed results');
  });
});

describe('GoalStore', () => {
  const testDir = join(tmpdir(), `nexus-goals-test-${Date.now()}`);
  let store: GoalStore;

  beforeEach(() => {
    store = new GoalStore(testDir);
  });

  it('should save and load a goal', async () => {
    const dna: GoalDNA = {
      id: 'test-goal-1',
      raw_input: 'test',
      intent: 'Test',
      success_criteria: ['Done'],
      constraints: [],
      complexity_score: 3,
      root: { id: 'r', title: 'Root', description: '', children: [], is_risk_node: false, status: 'pending', success_criteria: 'Done' },
      dependency_graph: {},
      risk_nodes: [],
      execution_log: [],
      audit_trail: '',
      created_at: new Date().toISOString(),
      status: 'pending',
    };

    await store.save(dna);
    const loaded = await store.load('test-goal-1');
    expect(loaded.intent).toBe('Test');
  });

  it('should list stored goal IDs', async () => {
    const dna: GoalDNA = {
      id: 'list-test',
      raw_input: 'test',
      intent: 'Test',
      success_criteria: [],
      constraints: [],
      complexity_score: 1,
      root: { id: 'r', title: 'Root', description: '', children: [], is_risk_node: false, status: 'pending', success_criteria: '' },
      dependency_graph: {},
      risk_nodes: [],
      execution_log: [],
      audit_trail: '',
      created_at: new Date().toISOString(),
      status: 'pending',
    };

    await store.save(dna);
    const ids = await store.list();
    expect(ids).toContain('list-test');
  });
});

describe('GoalDNAEngine', () => {
  it('should process raw input into a complete GoalDNA', async () => {
    const llm = createMockLLM();
    const testDir = join(tmpdir(), `nexus-engine-goals-${Date.now()}`);
    const engine = new GoalDNAEngine(
      new GoalParser(llm),
      new GoalDecomposer(llm),
      new RiskAnalyzer(),
      new AuditTrail(),
      new GoalStore(testDir),
    );

    const dna = await engine.process('Build a REST API', mockConfig);
    expect(dna.id).toBeDefined();
    expect(dna.intent).toBeDefined();
    expect(dna.root).toBeDefined();
    expect(dna.status).toBe('pending');
  });
});
