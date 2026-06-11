/**
 * NexusGateway — REST API server for NexusAgent
 */

import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { randomBytes } from 'crypto';
import type { NexusConfig, AgentResult } from '@nexusagent/core';
import type { MemoryManager } from '@nexusagent/memory';
import type { MasteryEngine } from '@nexusagent/mastery';
import type { GoalDNAEngine } from '@nexusagent/goaldna';
import type { SkillRegistry } from '@nexusagent/skills';

const TOKEN_FILE = '.nexus/.token';

export class NexusGateway {
  private app: express.Express;
  private config: NexusConfig;
  private memoryManager: MemoryManager;
  private masteryEngine: MasteryEngine;
  private goalDNAEngine: GoalDNAEngine;
  private skillRegistry: SkillRegistry;
  private authToken: string = '';
  private startTime: number = Date.now();
  private runningTasks: Map<string, Promise<AgentResult>> = new Map();
  private completedTasks: Map<string, AgentResult> = new Map();
  private agentRunner: ((input: string, onChunk?: (chunk: string) => void) => Promise<AgentResult>) | null = null;

  constructor(
    config: NexusConfig,
    memoryManager: MemoryManager,
    masteryEngine: MasteryEngine,
    goalDNAEngine: GoalDNAEngine,
    skillRegistry: SkillRegistry,
  ) {
    this.config = config;
    this.memoryManager = memoryManager;
    this.masteryEngine = masteryEngine;
    this.goalDNAEngine = goalDNAEngine;
    this.skillRegistry = skillRegistry;
    this.app = express();
    this.app.use(express.json());
  }

  /**
   * Set the agent runner function for processing tasks
   * @param runner - Function that takes input and returns AgentResult
   */
  setAgentRunner(runner: (input: string, onChunk?: (chunk: string) => void) => Promise<AgentResult>): void {
    this.agentRunner = runner;
  }

  /**
   * Start the gateway server
   */
  async start(): Promise<void> {
    // Load or generate auth token
    if (this.config.gateway.auth) {
      try {
        this.authToken = (await readFile(TOKEN_FILE, 'utf-8')).trim();
      } catch {
        this.authToken = randomBytes(32).toString('hex');
        try {
          await mkdir('.nexus', { recursive: true });
        } catch { /* dir exists */ }
        await writeFile(TOKEN_FILE, this.authToken, 'utf-8');
      }
    }

    // Auth middleware
    if (this.config.gateway.auth) {
      this.app.use((req: Request, res: Response, next: NextFunction) => {
        if (req.path === '/health') return next();
        const token = req.headers.authorization?.replace('Bearer ', '');
        if (token !== this.authToken) {
          res.status(401).json({ error: 'Unauthorized. Provide Bearer token.' });
          return;
        }
        next();
      });
    }

    this.setupRoutes();

    const port = this.config.gateway.port;
    const host = this.config.gateway.host;

    return new Promise((resolve) => {
      this.app.listen(port, host, () => {
        console.log(`NexusAgent gateway running on ${host}:${port}`);
        if (this.config.gateway.auth) {
          console.log(`Auth token: ${this.authToken}`);
        }
        resolve();
      });
    });
  }

  private setupRoutes(): void {
    // POST /task — Run an agent task (synchronous — waits for result)
    this.app.post('/task', async (req: Request, res: Response) => {
      const { input, context: _context } = req.body as { input?: string; context?: Record<string, unknown> };
      if (!input) {
        res.status(400).json({ error: 'input is required' });
        return;
      }

      if (!this.agentRunner) {
        res.status(503).json({ error: 'Agent not initialized' });
        return;
      }

      try {
        const result = await this.agentRunner(input);
        // Store result for later retrieval
        this.completedTasks.set(result.goal_id, result);
        res.json({ status: 'complete', ...result });
      } catch (error: unknown) {
        const err = error as Error;
        res.status(500).json({ error: err.message });
      }
    });

    // SSE streaming endpoint
    this.app.post('/stream', async (req: Request, res: Response) => {
      const { input } = req.body as { input: string };
      if (!input) { res.status(400).json({ error: 'input required' }); return; }
      if (!this.agentRunner) { res.status(503).json({ error: 'Agent not ready' }); return; }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      const send = (data: Record<string, unknown>) => res.write(`data: ${JSON.stringify(data)}\n\n`);

      try {
        const result = await this.agentRunner(input, (chunk: string) => {
          send({ type: 'chunk', content: chunk });
        });
        send({ type: 'result', data: result });
        res.write('data: [DONE]\n\n');
        res.end();
      } catch (err: unknown) {
        send({ type: 'error', error: (err as Error).message });
        res.end();
      }
    });

    // GET /goal/:id — Get completed task result
    this.app.get('/goal/:id', async (req: Request, res: Response) => {
      const goalId = String(req.params.id);
      const result = this.completedTasks.get(goalId);
      if (result) {
        res.json(result);
        return;
      }
      // Try GoalDNA audit trail as fallback
      try {
        const dna = await this.goalDNAEngine.getAuditTrail(goalId);
        res.json({ id: goalId, audit_trail: dna });
      } catch {
        res.status(404).json({ error: 'Goal not found' });
      }
    });

    // GET /goal/:id/audit — Get audit trail
    this.app.get('/goal/:id/audit', async (req: Request, res: Response) => {
      try {
        const trail = await this.goalDNAEngine.getAuditTrail(String(req.params.id));
        res.json({ audit_trail: trail });
      } catch {
        res.status(404).json({ error: 'Goal not found' });
      }
    });

    // GET /mastery — All skill records
    this.app.get('/mastery', async (_req: Request, res: Response) => {
      const records = await this.masteryEngine.getAllRecords();
      res.json(records);
    });

    // GET /mastery/:skill — Single skill record
    this.app.get('/mastery/:skill', async (req: Request, res: Response) => {
      const record = await this.masteryEngine.getRecord(String(req.params.skill));
      if (!record) {
        res.status(404).json({ error: 'Skill not found' });
        return;
      }
      res.json(record);
    });

    // POST /mastery/:skill/reset — Reset confidence
    this.app.post('/mastery/:skill/reset', async (req: Request, res: Response) => {
      await this.masteryEngine.setConfidence(String(req.params.skill), 50);
      res.json({ success: true, skill: req.params.skill, confidence: 50 });
    });

    // GET /memory/search — Search memory
    this.app.get('/memory/search', async (req: Request, res: Response) => {
      const q = (req.query.q as string) ?? '';
      const tier = (req.query.tier as string) ?? 'all';
      const result = await this.memoryManager.recall({ q, tier: tier as 'all' });
      res.json(result);
    });

    // GET /health — Health check
    this.app.get('/health', (_req: Request, res: Response) => {
      res.json({
        status: 'ok',
        version: '1.0.0',
        uptime_seconds: Math.floor((Date.now() - this.startTime) / 1000),
      });
    });

    // GET /report/latest — Latest mastery report
    this.app.get('/report/latest', async (_req: Request, res: Response) => {
      const report = await this.masteryEngine.generateReport();
      res.json(report);
    });
  }
}
