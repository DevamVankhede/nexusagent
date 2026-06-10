/**
 * FileOpsSkill — File operations: read, write, append, delete, list, exists, mkdir, move, copy
 */

import type { EventEmitter } from 'eventemitter3';
import { readFile, writeFile, appendFile, unlink, readdir, stat, mkdir, rename, copyFile } from 'fs/promises';
import { join, dirname, isAbsolute } from 'path';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

const SUPPORTED_OPS = ['read', 'write', 'append', 'delete', 'list', 'exists', 'mkdir', 'move', 'copy'];

export class FileOpsSkill extends BaseSkill {
  name = 'file_ops';
  description = 'Perform file operations: read, write, append, delete, list, exists, mkdir, move, copy';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    const errors: string[] = [];
    const op = input.context.operation as string | undefined;

    if (!op) {
      errors.push('operation is required');
    } else if (!SUPPORTED_OPS.includes(op)) {
      errors.push(`Unsupported operation: ${op}. Supported: ${SUPPORTED_OPS.join(', ')}`);
    }

    if (!input.context.path && op !== 'list') {
      errors.push('path is required');
    }

    if ((op === 'write' || op === 'append') && input.context.content === undefined) {
      errors.push('content is required for write/append operations');
    }

    if ((op === 'move' || op === 'copy') && !input.context.destination) {
      errors.push('destination is required for move/copy operations');
    }

    return { valid: errors.length === 0, errors };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const op = input.context.operation as string;
    const rawPath = input.context.path as string;
    const filePath = rawPath && isAbsolute(rawPath) ? rawPath : join(process.cwd(), rawPath ?? '.');
    const start = Date.now();

    switch (op) {
      case 'read': {
        const content = await readFile(filePath, 'utf-8');
        return { success: true, output: { content }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
      }
      case 'write': {
        await mkdir(dirname(filePath), { recursive: true });
        await writeFile(filePath, input.context.content as string, 'utf-8');
        return { success: true, output: { written: true }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
      }
      case 'append': {
        await appendFile(filePath, input.context.content as string, 'utf-8');
        return { success: true, output: { appended: true }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
      }
      case 'delete': {
        await unlink(filePath);
        return { success: true, output: { deleted: true }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
      }
      case 'list': {
        const dirPath = rawPath && isAbsolute(rawPath) ? rawPath : (rawPath ? join(process.cwd(), rawPath) : process.cwd());
        const files = await readdir(dirPath);
        return { success: true, output: { files }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
      }
      case 'exists': {
        try {
          await stat(filePath);
          return { success: true, output: { exists: true }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
        } catch {
          return { success: true, output: { exists: false }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
        }
      }
      case 'mkdir': {
        await mkdir(filePath, { recursive: true });
        return { success: true, output: { created: true }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
      }
      case 'move': {
        const dest = join(process.cwd(), input.context.destination as string);
        await rename(filePath, dest);
        return { success: true, output: { moved: true }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
      }
      case 'copy': {
        const destCopy = join(process.cwd(), input.context.destination as string);
        await copyFile(filePath, destCopy);
        return { success: true, output: { copied: true }, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
      }
      default:
        return { success: false, output: null, error: `Unknown operation: ${op}`, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    }
  }
}
