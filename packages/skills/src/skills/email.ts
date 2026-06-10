/**
 * EmailSkill — Send emails using nodemailer
 */

import type { EventEmitter } from 'eventemitter3';
import nodemailer from 'nodemailer';
import type { SkillInput, SkillResult, ValidationResult, NexusConfig } from '@nexusagent/core';
import { BaseSkill } from '../base-skill.js';

export class EmailSkill extends BaseSkill {
  name = 'email';
  description = 'Send emails via SMTP';

  constructor(masteryBus: EventEmitter, config: NexusConfig) {
    super(masteryBus, config);
  }

  validate(input: SkillInput): ValidationResult {
    const errors: string[] = [];
    const op = (input.context.operation as string) ?? 'send';

    if (op !== 'send') {
      errors.push(`Unsupported operation: ${op}. Only "send" is currently supported.`);
    }

    if (!input.context.to) errors.push('to is required');
    if (!input.context.subject) errors.push('subject is required');
    if (!input.context.body) errors.push('body is required');

    return { valid: errors.length === 0, errors };
  }

  async executeInternal(input: SkillInput): Promise<SkillResult> {
    const start = Date.now();

    try {
      // Use Ethereal test account by default (no real emails sent)
      const testAccount = await nodemailer.createTestAccount();
      const transporter = nodemailer.createTransport({
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      });

      const info = await transporter.sendMail({
        from: input.context.from as string ?? 'nexusagent@localhost',
        to: input.context.to as string,
        subject: input.context.subject as string,
        text: input.context.body as string,
        html: input.context.html as string | undefined,
      });

      return {
        success: true,
        output: {
          messageId: info.messageId,
          accepted: info.accepted,
          rejected: info.rejected,
          previewUrl: nodemailer.getTestMessageUrl(info),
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
        error: `Email failed: ${err.message}`,
        duration_ms: Date.now() - start,
        skill_name: this.name,
        timestamp: new Date().toISOString(),
      };
    }
  }
}
