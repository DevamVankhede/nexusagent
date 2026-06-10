/**
 * ShellSkill — Run shell commands in a sandboxed child process
 */

import type { EventEmitter } from 'eventemitter3';
import { spawn } from 'child_process';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

const BLOCKED_COMMANDS = ['rm -rf /', 'mkfs', 'dd if=', 'chmod 777 /'];
const DEFAULT_TIMEOUT = 60000;

export class ShellSkill extends BaseSkill {
  name = 'shell';
  description = 'Run shell commands with timeout and safety checks';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    const errors: string[] = [];
    const command = (input.context.command as string) ?? input.task;

    if (!command) {
      errors.push('command is required');
    } else {
      const lowerCmd = command.toLowerCase();
      for (const blocked of BLOCKED_COMMANDS) {
        if (lowerCmd.includes(blocked.toLowerCase())) {
          errors.push(`Blocked command: ${blocked}`);
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    let command = (input.context.command as string) ?? input.task;
    const timeout = (input.context.timeout as number) ?? DEFAULT_TIMEOUT;
    const cwd = (input.context.cwd as string) ?? process.cwd();
    const start = Date.now();

    // Fix Windows `start` commands with multi-word app names
    // `start Docker Desktop` → `start "" "Docker Desktop"`
    if (process.platform === 'win32') {
      const startMatch = command.match(/^start\s+(.+)$/i);
      if (startMatch && !startMatch[1].startsWith('"') && !startMatch[1].startsWith('/')) {
        const target = startMatch[1].trim();
        // If target contains spaces and isn't already quoted, quote it
        if (target.includes(' ') && !target.startsWith('"')) {
          command = `start "" "${target}"`;
        }
      }
    }

    return new Promise<SkillResult>((resolve) => {
      const isWindows = process.platform === 'win32';
      const proc = spawn(isWindows ? 'cmd' : 'bash', isWindows ? ['/c', command] : ['-c', command], {
        timeout,
        cwd,
        env: { ...process.env },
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
