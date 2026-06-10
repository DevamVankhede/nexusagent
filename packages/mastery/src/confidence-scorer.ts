/**
 * ConfidenceScorer — Updates skill confidence using exponential moving average
 */

/** EMA weight for new observations */
const ALPHA = 0.2;

export class ConfidenceScorer {
  /**
   * Record a successful skill execution
   * @param current - Current confidence score (0-100)
   * @param streak - Current streak count
   * @returns Updated confidence and streak
   */
  recordSuccess(current: number, streak: number): { confidence: number; streak: number } {
    const confidence = Math.min(100, Math.round(current * (1 - ALPHA) + 100 * ALPHA));
    const newStreak = streak >= 0 ? streak + 1 : 1;
    return { confidence, streak: newStreak };
  }

  /**
   * Record a failed skill execution
   * @param current - Current confidence score (0-100)
   * @param streak - Current streak count
   * @returns Updated confidence and streak
   */
  recordFailure(current: number, streak: number): { confidence: number; streak: number } {
    const confidence = Math.max(0, Math.round(current * (1 - ALPHA) + 0 * ALPHA));
    const newStreak = streak <= 0 ? streak - 1 : -1;
    return { confidence, streak: newStreak };
  }
}
