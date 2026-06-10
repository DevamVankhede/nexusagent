/**
 * AuditTrail — Generates plain-English narratives from execution logs
 */

import type { GoalDNA, ExecutionLogEntry } from '@nexusagent/core';

export class AuditTrail {
  /**
   * Generate a plain-English narrative from the execution log
   * @param dna - The GoalDNA record with execution log
   * @returns A human-readable paragraph describing what happened
   */
  generate(dna: GoalDNA): string {
    if (dna.execution_log.length === 0) {
      return `Goal "${dna.intent}" was created but no actions have been executed yet.`;
    }

    const sentences: string[] = [];

    for (let i = 0; i < dna.execution_log.length; i++) {
      const entry = dna.execution_log[i];
      if (i === 0) {
        sentences.push(`I started by ${entry.action}.`);
      } else {
        sentences.push(`Then I ${entry.action} because ${entry.explanation}.`);
      }
      if (entry.result) {
        sentences.push(`The result was: ${entry.result}.`);
      }
    }

    const lastEntry = dna.execution_log[dna.execution_log.length - 1];
    if (lastEntry && dna.status === 'complete') {
      sentences.push('The goal was completed successfully.');
    } else if (lastEntry && dna.status === 'failed') {
      sentences.push('The goal failed during execution.');
    }

    return sentences.join(' ');
  }

  /**
   * Add a new execution log entry (immutable — returns new GoalDNA)
   * @param dna - Current GoalDNA record
   * @param entry - New execution log entry to append
   * @returns New GoalDNA with the entry appended
   */
  addEntry(dna: GoalDNA, entry: ExecutionLogEntry): GoalDNA {
    return {
      ...dna,
      execution_log: [...dna.execution_log, entry],
    };
  }
}
