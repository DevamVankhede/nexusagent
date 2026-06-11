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

    const prompt = `You are a TypeScript expert writing NexusAgent skills.

Create a TypeScript skill class for: "${description}"

The skill must extend BaseSkill and follow this exact pattern:

\`\`\`typescript
import type { EventEmitter } from 'eventemitter3';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class ExampleSkill extends BaseSkill {
  name = 'example_skill';
  description = 'One line description';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    // validate input.context fields
    return { valid: true, errors: [] };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const start = Date.now();
    try {
      // implementation
      return { success: true, output: {}, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    } catch (e: unknown) {
      return { success: false, output: null, error: (e as Error).message, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    }
  }
}
\`\`\`

Return ONLY the TypeScript code, no explanation, no markdown fences.`;

    try {
      const skillCode = await this.llmClient.complete([{ role: 'user', content: prompt }], { temperature: 0.3, max_tokens: 1500 });
      const clean = skillCode.replace(/```typescript\n?/g, '').replace(/```\n?/g, '').trim();

      // Extract class name and skill name
      const classMatch = clean.match(/export class (\w+)/);
      const nameMatch = clean.match(/name = ['"]([^'"]+)['"]/);
      const className = classMatch?.[1] ?? `ForgedSkill${Date.now()}`;
      const skillName = nameMatch?.[1] ?? `forged_${Date.now()}`;

      await mkdir(SKILLS_DIR, { recursive: true });
      const tsPath = join(SKILLS_DIR, `${skillName}.ts`);
      const mdPath = join(SKILLS_DIR, `${skillName}.md`);

      await writeFile(tsPath, clean, 'utf-8');
      await writeFile(mdPath, `---\nname: ${skillName}\ngenerated: true\n---\n\n${description}`, 'utf-8');

      return {
        success: true,
        output: { skill_name: skillName, class_name: className, ts_path: tsPath, md_path: mdPath, code: clean.slice(0, 500) + '...' },
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    } catch (e: unknown) {
      return { success: false, output: null, error: (e as Error).message, duration_ms: Date.now() - start, skill_name: this.name, timestamp: new Date().toISOString() };
    }
  }
}
