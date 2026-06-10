/**
 * GoalDNAEngine — Main orchestrator for the GoalDNA intention graph
 */

import { v4 as uuidv4 } from 'uuid';
import type { ILLMClient, NexusConfig, GoalDNA, ExecutionLogEntry } from '@nexusagent/core';
import { GoalParser } from './goal-parser.js';
import { GoalDecomposer } from './goal-decomposer.js';
import { RiskAnalyzer } from './risk-analyzer.js';
import { AuditTrail } from './audit-trail.js';
import { GoalStore } from './goal-store.js';

export class GoalDNAEngine {
  private parser: GoalParser;
  private decomposer: GoalDecomposer;
  private riskAnalyzer: RiskAnalyzer;
  private auditTrail: AuditTrail;
  private store: GoalStore;

  /**
   * @param parser - GoalParser instance
   * @param decomposer - GoalDecomposer instance
   * @param riskAnalyzer - RiskAnalyzer instance
   * @param auditTrail - AuditTrail instance
   * @param store - GoalStore instance
   */
  constructor(
    parser: GoalParser,
    decomposer: GoalDecomposer,
    riskAnalyzer: RiskAnalyzer,
    auditTrail: AuditTrail,
    store: GoalStore,
  ) {
    this.parser = parser;
    this.decomposer = decomposer;
    this.riskAnalyzer = riskAnalyzer;
    this.auditTrail = auditTrail;
    this.store = store;
  }

  /**
   * Factory method to create a GoalDNAEngine with default components
   * @param llmClient - LLM client for parsing and decomposition
   * @returns Configured GoalDNAEngine
   */
  static create(llmClient: ILLMClient): GoalDNAEngine {
    return new GoalDNAEngine(
      new GoalParser(llmClient),
      new GoalDecomposer(llmClient),
      new RiskAnalyzer(),
      new AuditTrail(),
      new GoalStore(),
    );
  }

  /**
   * Process raw user input into a full GoalDNA record.
   * Uses a fast-path for simple inputs (greetings, short queries) to avoid
   * unnecessary LLM round-trips — skipping parser and decomposer entirely.
   * @param rawInput - The user's raw text input
   * @param config - NexusConfig for context
   * @returns Complete GoalDNA record
   */
  async process(rawInput: string, config: NexusConfig): Promise<GoalDNA> {
    // Fast-path: skip 2 LLM calls for simple inputs
    if (this.isSimpleInput(rawInput)) {
      const dna: GoalDNA = {
        id: uuidv4(),
        raw_input: rawInput,
        intent: rawInput,
        success_criteria: ['Respond appropriately'],
        constraints: [],
        complexity_score: 1,
        root: {
          id: uuidv4(),
          title: rawInput,
          description: rawInput,
          children: [],
          is_risk_node: false,
          status: 'pending',
          success_criteria: 'Respond appropriately',
        },
        dependency_graph: {},
        risk_nodes: [],
        execution_log: [],
        audit_trail: '',
        created_at: new Date().toISOString(),
        status: 'pending',
      };
      dna.audit_trail = this.auditTrail.generate(dna);
      // Fire-and-forget save (don't block response)
      this.store.save(dna).catch(() => {});
      return dna;
    }

    // Full pipeline for complex inputs
    // Step 1: Parse
    const goalObject = await this.parser.parse(rawInput, config);

    // Step 2: Decompose into sub-goal tree
    const root = await this.decomposer.decompose(goalObject);

    // Step 3: Analyze risks
    const riskNodes = this.riskAnalyzer.analyze(root);

    // Step 4: Build dependency graph (simple parent→children mapping)
    const dependencyGraph: Record<string, string[]> = {};
    this.buildDependencyGraph(root, dependencyGraph);

    // Step 5: Assemble GoalDNA
    const dna: GoalDNA = {
      id: uuidv4(),
      raw_input: rawInput,
      intent: goalObject.intent,
      success_criteria: goalObject.success_criteria,
      constraints: goalObject.constraints,
      complexity_score: goalObject.complexity_score,
      root,
      dependency_graph: dependencyGraph,
      risk_nodes: riskNodes,
      execution_log: [],
      audit_trail: '',
      created_at: new Date().toISOString(),
      status: 'pending',
    };

    // Step 6: Generate initial audit trail
    dna.audit_trail = this.auditTrail.generate(dna);

    // Step 7: Save
    await this.store.save(dna);

    return dna;
  }

  /**
   * Detect simple inputs that don't need GoalDNA decomposition.
   * Matches greetings, short queries, and single-turn conversations.
   * @param input - Raw user input
   * @returns true if the input is simple enough to skip LLM parsing
   */
  private isSimpleInput(input: string): boolean {
    const trimmed = input.trim();

    // Very short inputs are always simple
    if (trimmed.length < 80) return true;

    // Greetings and farewells
    const simplePatterns = /^(hi|hello|hey|howdy|greetings|sup|yo|good\s*(morning|afternoon|evening|night)|bye|goodbye|see\s*ya|later|thanks|thank\s*you|ok|okay|yes|no|yep|nope|sure|cool|nice|great|awesome|wow|lol|haha|ugga)[\s!?.]*$/i;
    if (simplePatterns.test(trimmed)) return true;

    // Simple questions (what is, who is, how to, etc.)
    const simpleQuestionPatterns = /^(what|who|where|when|why|how|is|are|can|could|should|would|do|does|did|will)\s/i;
    if (simpleQuestionPatterns.test(trimmed) && trimmed.length < 150) return true;

    return false;
  }

  /**
   * Add an execution log entry to an existing goal
   * @param goalId - The goal ID to update
   * @param log - New execution log entry
   * @returns Updated GoalDNA record
   */
  async complete(goalId: string, log: ExecutionLogEntry): Promise<GoalDNA> {
    const dna = await this.store.load(goalId);
    const updated = this.auditTrail.addEntry(dna, log);
    updated.audit_trail = this.auditTrail.generate(updated);
    await this.store.save(updated);
    return updated;
  }

  /**
   * Get the audit trail narrative for a goal
   * @param goalId - The goal ID
   * @returns Plain-English audit trail
   */
  async getAuditTrail(goalId: string): Promise<string> {
    const dna = await this.store.load(goalId);
    return dna.audit_trail;
  }

  /**
   * Build a dependency graph from the goal tree
   * @param node - Current node
   * @param graph - Accumulator graph
   */
  private buildDependencyGraph(node: { id: string; children: { id: string; children: unknown[] }[] }, graph: Record<string, string[]>): void {
    if (node.children.length > 0) {
      graph[node.id] = node.children.map((c: { id: string }) => c.id);
      for (const child of node.children) {
        this.buildDependencyGraph(child as { id: string; children: { id: string; children: unknown[] }[] }, graph);
      }
    }
  }
}
