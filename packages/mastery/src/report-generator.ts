/**
 * ReportGenerator — Generates weekly mastery reports
 */

import type { MasteryReport, MasteryReportSkill, MasteryStatus, SkillRecord } from '@nexusagent/core';
import { MasteryStore } from './mastery-store.js';

/**
 * Determine mastery status from confidence score
 * @param confidence - Skill confidence (0-100)
 * @param pendingReview - Whether the skill is pending review
 * @returns Mastery status label
 */
function getStatus(confidence: number, pendingReview: boolean): MasteryStatus {
  if (pendingReview) return 'rewriting';
  if (confidence >= 90) return 'mastered';
  if (confidence >= 70) return 'improving';
  if (confidence >= 50) return 'watch';
  return 'degraded';
}

export class ReportGenerator {
  /**
   * Generate a mastery report for the given period
   * @param store - MasteryStore to load records from
   * @param periodDays - Number of days to cover (default 7)
   * @returns MasteryReport
   */
  async generate(store: MasteryStore, periodDays: number = 7): Promise<MasteryReport> {
    const records = await store.load();
    const now = new Date();
    const periodStart = new Date(now.getTime() - periodDays * 24 * 60 * 60 * 1000);

    const skills: MasteryReportSkill[] = Object.values(records).map((record: SkillRecord) => {
      const status = getStatus(record.confidence, record.pending_review);
      const rewrites = record.instruction_versions.filter(
        (v) => new Date(v.created_at) >= periodStart,
      ).length - 1; // subtract initial version

      return {
        name: record.name,
        confidence: record.confidence,
        confidence_delta: record.success_count - record.failure_count,
        status,
        rewrites_this_period: Math.max(0, rewrites),
      };
    });

    skills.sort((a, b) => b.confidence - a.confidence);

    const masteredCount = skills.filter((s) => s.status === 'mastered').length;
    const degradedCount = skills.filter((s) => s.status === 'degraded' || s.status === 'rewriting').length;

    const summary = `Mastery Report: ${skills.length} skills tracked. ${masteredCount} mastered, ${degradedCount} need attention.`;

    return {
      generated_at: now.toISOString(),
      period_start: periodStart.toISOString(),
      period_end: now.toISOString(),
      skills,
      summary,
    };
  }

  /**
   * Format a report as a readable string with ASCII confidence bars
   * @param report - The mastery report
   * @returns Formatted string
   */
  format(report: MasteryReport): string {
    const lines: string[] = [];
    lines.push(`┌─────────────────────────────────────────────────────────────┐`);
    lines.push(`│  NexusAgent Mastery Report  (${report.period_start.slice(0, 10)} → ${report.period_end.slice(0, 10)})  │`);
    lines.push(`├─────────────────┬──────────────┬────────────────────────────┤`);
    lines.push(`│ Skill           │ Confidence   │ Status                     │`);
    lines.push(`├─────────────────┼──────────────┼────────────────────────────┤`);

    for (const skill of report.skills) {
      const filled = Math.round(skill.confidence / 10);
      const empty = 10 - filled;
      const bar = '█'.repeat(filled) + '░'.repeat(empty);
      const statusEmoji = skill.status === 'mastered' ? '✅' : skill.status === 'improving' ? '📈' : skill.status === 'watch' ? '👀' : '⚠️';
      const name = skill.name.padEnd(15).slice(0, 15);
      const conf = `${bar} ${skill.confidence}`.padEnd(12);
      const status = `${statusEmoji} ${skill.status.toUpperCase()}`.padEnd(26);
      lines.push(`│ ${name} │ ${conf} │ ${status} │`);
    }

    lines.push(`└─────────────────┴──────────────┴────────────────────────────┘`);
    lines.push('');
    lines.push(report.summary);
    return lines.join('\n');
  }
}
