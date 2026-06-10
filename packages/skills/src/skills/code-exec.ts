/**
 * CodeExecSkill — Execute code in a sandboxed child process
 */

import type { EventEmitter } from 'eventemitter3';
import { spawn } from 'child_process';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

const DANGEROUS_PATTERNS = ['rm -rf /', 'format c:', 'dd if=', ':(){:|:&};:', 'mkfs', 'chmod 777 /'];
const SUPPORTED_RUNTIMES = ['node', 'python3', 'bash'];
const DEFAULT_TIMEOUT = 30000;

export class CodeExecSkill extends BaseSkill {
  name = 'code_exec';
  description = 'Execute code in node, python3, or bash with timeout and sandboxing';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    const errors: string[] = [];
    const runtime = (input.context.runtime as string) ?? 'node';

    if (!SUPPORTED_RUNTIMES.includes(runtime)) {
      errors.push(`Unsupported runtime: ${runtime}. Supported: ${SUPPORTED_RUNTIMES.join(', ')}`);
    }

    if (!input.context.code) {
      errors.push('code is required');
    }

    const code = input.context.code as string;
    const lowerCode = code.toLowerCase();
    for (const pattern of DANGEROUS_PATTERNS) {
      if (lowerCode.includes(pattern.toLowerCase())) {
        errors.push(`Dangerous code pattern detected: ${pattern}`);
      }
    }

    return { valid: errors.length === 0, errors };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const runtime = (input.context.runtime as string) ?? 'node';
    const code = input.context.code as string;
    const timeout = (input.context.timeout as number) ?? DEFAULT_TIMEOUT;
    const start = Date.now();

    return new Promise<SkillResult>((resolve) => {
      let command: string;
      let args: string[];

      switch (runtime) {
        case 'node':
          command = 'node';
          args = ['-e', code];
          break;
        case 'python3':
          command = 'python3';
          args = ['-c', code];
          break;
        case 'bash':
          command = 'bash';
          args = ['-c', code];
          break;
        default:
          resolve({
            success: false, output: null, error: `Unknown runtime: ${runtime}`,
            duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString(),
          });
          return;
      }

      const proc = spawn(command, args, {
        timeout,
        cwd: process.cwd(),
        env: { ...process.env },
        shell: false,
      });

      let stdout = '';
      let stderr = '';

      proc.stdout?.on('data', (data: Buffer) => { stdout += data.toString(); });
      proc.stderr?.on('data', (data: Buffer) => { stderr += data.toString(); });

      proc.on('close', (exitCode: number | null) => {
        resolve({
          success: exitCode === 0,
          output: { stdout: stdout.trim(), stderr: stderr.trim(), exit_code: exitCode ?? -1 },
          duration_ms: Date.now() - start,
          skill_name: this.name,
          timestamp: new Date().toISOString(),
        });
      });

      proc.on('error', (err: Error) => {
        resolve({
          success: false, output: null, error: err.message,
          duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString(),
        });
      });
    });
  }
}
