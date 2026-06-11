/**
 * NexusAgent Core Types
 * All shared interfaces and types for the NexusAgent system.
 */

import { z } from 'zod';

// ─── Configuration ─────────────────────────────────────────────

/** Zod schema for validating nexus.config.json */
export const NexusConfigSchema = z.object({
  provider: z.enum(['anthropic', 'openai', 'google', 'mistral', 'ollama', 'nvidia', 'custom']),
  apiKey: z.string().min(1),
  model: z.string(),
  baseUrl: z.string().optional(),
  persona: z.string().optional(),
  masteryEngine: z.boolean().default(true),
  masteryThreshold: z.number().min(0).max(100).default(60),
  goalDNA: z.boolean().default(true),
  memory: z.enum(['persistent', 'session']).default('persistent'),
  channels: z.array(z.string()).default(['cli']),
  gateway: z.object({
    port: z.number().default(7432),
    host: z.string().default('localhost'),
    auth: z.boolean().default(true),
  }).default({}),
  slack: z.object({
    enabled: z.boolean().default(false),
    botToken: z.string().default(''),
    appToken: z.string().default(''),
  }).default({}),
  telegram: z.object({
    enabled: z.boolean().default(false),
    botToken: z.string().default(''),
  }).default({}),
  logging: z.object({
    level: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    file: z.string().default('.nexus/nexus.log'),
  }).default({}),
  maxIterations: z.number().min(1).max(50).default(15),
  maxTokens: z.number().min(256).max(8192).default(2048),
  braveApiKey: z.string().optional(),
  serpApiKey: z.string().optional(),
});

/** Full NexusAgent configuration */
export type NexusConfig = z.infer<typeof NexusConfigSchema>;

// ─── Skills ────────────────────────────────────────────────────

/** Input passed to every skill's execute() method */
export interface SkillInput {
  task: string;
  context: Record<string, unknown>;
  memory?: MemoryEntry[];
  config: NexusConfig;
}

/** Structured result returned by every skill */
export interface SkillResult {
  success: boolean;
  output: unknown;
  error?: string;
  duration_ms: number;
  skill_name: string;
  timestamp: string;
  metadata?: Record<string, unknown>;
}

/** Validation result from skill input validation */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/** Interface that every skill must implement */
export interface ISkill {
  name: string;
  description: string;
  version: string;
  execute(input: SkillInput): Promise<SkillResult>;
  validate(input: SkillInput): ValidationResult;
}

// ─── Mastery Engine ────────────────────────────────────────────

/** A single version of a skill's instruction */
export interface InstructionVersion {
  version: number;
  instruction: string;
  created_at: string;
  reason: string;
}

/** Full record for a tracked skill in the Mastery Engine */
export interface SkillRecord {
  name: string;
  description: string;
  confidence: number;
  streak: number;
  success_count: number;
  failure_count: number;
  last_failure?: string;
  last_success?: string;
  instruction_versions: InstructionVersion[];
  pending_review: boolean;
  human_verified: number;
}

/** Event emitted when a skill completes execution */
export interface SkillEvent {
  skill_name: string;
  success: boolean;
  duration_ms: number;
  error?: string;
  timestamp: string;
  task_id: string;
}

/** Status categories for mastery reporting */
export type MasteryStatus = 'mastered' | 'improving' | 'watch' | 'degraded' | 'rewriting';

/** Per-skill summary in a mastery report */
export interface MasteryReportSkill {
  name: string;
  confidence: number;
  confidence_delta: number;
  status: MasteryStatus;
  rewrites_this_period: number;
}

/** Full mastery report covering a time period */
export interface MasteryReport {
  generated_at: string;
  period_start: string;
  period_end: string;
  skills: MasteryReportSkill[];
  summary: string;
}

// ─── GoalDNA ───────────────────────────────────────────────────

/** A single node in the goal decomposition tree */
export interface GoalNode {
  id: string;
  title: string;
  description: string;
  parent_id?: string;
  children: GoalNode[];
  tool_required?: string;
  confidence_required?: number;
  is_risk_node: boolean;
  risk_reason?: string;
  status: 'pending' | 'running' | 'complete' | 'failed';
  success_criteria: string;
}

/** An entry in the GoalDNA execution log */
export interface ExecutionLogEntry {
  timestamp: string;
  node_id: string;
  action: string;
  result: string;
  explanation: string;
}

/** Complete GoalDNA record for a user task */
export interface GoalDNA {
  id: string;
  raw_input: string;
  intent: string;
  success_criteria: string[];
  constraints: string[];
  complexity_score: number;
  root: GoalNode;
  dependency_graph: Record<string, string[]>;
  risk_nodes: string[];
  execution_log: ExecutionLogEntry[];
  audit_trail: string;
  created_at: string;
  completed_at?: string;
  status: 'pending' | 'running' | 'complete' | 'failed';
}

/** Intermediate goal object from parsing (before decomposition) */
export interface GoalObject {
  intent: string;
  success_criteria: string[];
  constraints: string[];
  complexity_score: number;
}

// ─── Memory ────────────────────────────────────────────────────

/** A single memory entry across all tiers */
export interface MemoryEntry {
  id: string;
  tier: 'working' | 'episodic' | 'semantic';
  content: string;
  tags: string[];
  created_at: string;
  expires_at?: string;
  source: string;
}

// ─── LLM Provider ──────────────────────────────────────────────

/** Message format for LLM conversations */
export interface LLMMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

/** Options for LLM completion calls */
export interface LLMOptions {
  max_tokens?: number;
  temperature?: number;
  system?: string;
}

/** Interface that every LLM provider must implement */
export interface ILLMClient {
  complete(messages: LLMMessage[], options?: LLMOptions): Promise<string>;
  stream(messages: LLMMessage[], onChunk: (chunk: string) => void, options?: LLMOptions): Promise<void>;
  getModel(): string;
  getProvider(): string;
}

// ─── Agent Runtime ─────────────────────────────────────────────

/** Record of a single skill call during agent execution */
export interface SkillCallRecord {
  skill: string;
  input: string;
  output: string;
  success: boolean;
  duration_ms: number;
}

/** Final result from an agent run */
export interface AgentResult {
  output: string;
  goal_id: string;
  skill_calls: SkillCallRecord[];
  total_time_ms: number;
  success: boolean;
}

/** Event emitted during agent execution */
export interface AgentEvent {
  type: string;
  payload: unknown;
  timestamp: string;
  goal_id?: string;
}
