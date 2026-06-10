/**
 * SkillForgeSkill — Generate new skills from natural language descriptions
 */

import type { EventEmitter } from 'eventemitter3';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig, ILLMClient } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

const SKILLS_DIR = '.nexus/skills';

export class SkillForgeSkill extends BaseSkill {
  name = 'skill_forge';
  description = 'Generate a new skill from a natural language description';
  private llmClient: ILLMClient;

  constructor(masteryBus: EventEmitter, config: NexusConfig, llmClient: ILLMClient) {
    super(masteryBus, config);
    this.llmClient = llmClient;
  }

  validate(input: SkillInput): ValidationResult {
    if (!input.task || input.task.trim().length === 0) {
      return { valid: false, errors: ['Skill description is required'] };
    }
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const description = input.task;
    const start = Date.now();

    try {
      const prompt = `Generate a SKILL.md file for an AI skill described as: ${description}

Format the output as:
---
name: skill-name
description: One-line description
triggers: ["trigger1", "trigger2"]
---

# Skill Name

## Purpose
Brief description of what this skill does.

## Usage
How to invoke this skill and what parameters it needs.

## Implementation
Step-by-step implementation details.

## Error Handling
How to handle failures gracefully.`;

      const skillContent = await this.llmClient.complete([
        { role: 'user', content: prompt },
      ], { temperature: 0.5, max_tokens: 1000 });

      // Extract skill name from content
      const nameMatch = skillContent.match(/name:\s*(.+)/);
      const skillName = nameMatch ? nameMatch[1].trim() : `skill-${Date.now()}`;

      // Save to .nexus/skills/
      try {
        await mkdir(SKILLS_DIR, { recursive: true });
      } catch {
        // dir exists
      }
      const filePath = join(SKILLS_DIR, `${skillName}.md`);
      await writeFile(filePath, skillContent, 'utf-8');

      return {
        success: true,
        output: {
          skill_name: skillName,
          file_path: filePath,
          content: skillContent,
        },
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    } catch (error: unknown) {
      const err = error as Error;
      return {
        success: false,
        output: null,
        error: `Skill forge failed: ${err.message}`,
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    }
  }
}
