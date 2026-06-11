/**
 * ConfidenceScorer — EMA-based confidence with per-context buckets
 */

const ALPHA = 0.2;
const BUCKET_ALPHA = 0.3;

export interface ContextBucket {
  context: string;
  confidence: number;
  samples: number;
}

export class ConfidenceScorer {
  recordSuccess(current: number, streak: number): { confidence: number; streak: number } {
    return {
      confidence: Math.min(100, Math.round(current * (1 - ALPHA) + 100 * ALPHA)),
      streak: streak >= 0 ? streak + 1 : 1,
    };
  }

  recordFailure(current: number, streak: number): { confidence: number; streak: number } {
    return {
      confidence: Math.max(0, Math.round(current * (1 - ALPHA) + 0 * ALPHA)),
      streak: streak <= 0 ? streak - 1 : -1,
    };
  }

  updateBucket(bucket: ContextBucket | undefined, success: boolean, context: string): ContextBucket {
    if (!bucket) return { context, confidence: success ? 70 : 30, samples: 1 };
    const target = success ? 100 : 0;
    return {
      context,
      confidence: Math.round(bucket.confidence * (1 - BUCKET_ALPHA) + target * BUCKET_ALPHA),
      samples: bucket.samples + 1,
    };
  }

  /** Get contextual confidence: blends global + bucket if available */
  effectiveConfidence(global: number, bucket?: ContextBucket): number {
    if (!bucket || bucket.samples < 3) return global;
    return Math.round(global * 0.6 + bucket.confidence * 0.4);
  }
}
