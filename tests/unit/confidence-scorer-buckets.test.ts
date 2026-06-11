/**
 * Tests for Upgrade #12 — ConfidenceScorer with per-context buckets
 *
 * Place at: tests/unit/confidence-scorer-buckets.test.ts
 *
 * NOTE: This file tests the NEW behavior added on top of the existing
 * confidence-scorer.test.ts (recordSuccess/recordFailure tests stay as-is —
 * keep that file too). This file focuses on updateBucket() and
 * effectiveConfidence().
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { ConfidenceScorer, type ContextBucket } from '../../packages/mastery/src/confidence-scorer';

describe('ConfidenceScorer — context buckets (Upgrade #12)', () => {
  let scorer: ConfidenceScorer;

  beforeEach(() => {
    scorer = new ConfidenceScorer();
  });

  describe('updateBucket()', () => {
    it('creates a new bucket with confidence 70 and samples=1 on first success', () => {
      const bucket = scorer.updateBucket(undefined, true, 'docker commands');
      expect(bucket.context).toBe('docker commands');
      expect(bucket.confidence).toBe(70);
      expect(bucket.samples).toBe(1);
    });

    it('creates a new bucket with confidence 30 and samples=1 on first failure', () => {
      const bucket = scorer.updateBucket(undefined, false, 'docker commands');
      expect(bucket.confidence).toBe(30);
      expect(bucket.samples).toBe(1);
    });

    it('increments samples and moves confidence toward 100 on repeated success', () => {
      let bucket: ContextBucket | undefined;
      bucket = scorer.updateBucket(bucket, true, 'git commands');
      const conf1 = bucket.confidence;
      bucket = scorer.updateBucket(bucket, true, 'git commands');
      const conf2 = bucket.confidence;

      expect(bucket.samples).toBe(2);
      expect(conf2).toBeGreaterThanOrEqual(conf1);
      expect(conf2).toBeLessThanOrEqual(100);
    });

    it('moves confidence toward 0 on repeated failure', () => {
      let bucket: ContextBucket | undefined;
      bucket = scorer.updateBucket(bucket, false, 'payment api calls');
      const conf1 = bucket.confidence;
      bucket = scorer.updateBucket(bucket, false, 'payment api calls');
      const conf2 = bucket.confidence;

      expect(conf2).toBeLessThanOrEqual(conf1);
      expect(conf2).toBeGreaterThanOrEqual(0);
    });

    it('preserves the context label across updates', () => {
      let bucket: ContextBucket | undefined;
      bucket = scorer.updateBucket(bucket, true, 'npm install');
      bucket = scorer.updateBucket(bucket, false, 'npm install');
      expect(bucket.context).toBe('npm install');
    });

    it('converges toward high confidence after many successes', () => {
      let bucket: ContextBucket | undefined;
      for (let i = 0; i < 15; i++) {
        bucket = scorer.updateBucket(bucket, true, 'safe commands');
      }
      expect(bucket!.confidence).toBeGreaterThan(85);
      expect(bucket!.samples).toBe(15);
    });

    it('converges toward low confidence after many failures', () => {
      let bucket: ContextBucket | undefined;
      for (let i = 0; i < 15; i++) {
        bucket = scorer.updateBucket(bucket, false, 'risky commands');
      }
      expect(bucket!.confidence).toBeLessThan(15);
    });
  });

  describe('effectiveConfidence()', () => {
    it('returns the global score unchanged when no bucket exists', () => {
      const result = scorer.effectiveConfidence(80);
      expect(result).toBe(80);
    });

    it('returns the global score unchanged when bucket has fewer than 3 samples', () => {
      const bucket: ContextBucket = { context: 'docker', confidence: 10, samples: 2 };
      const result = scorer.effectiveConfidence(80, bucket);
      expect(result).toBe(80);
    });

    it('blends global and bucket confidence (60/40) once bucket has >= 3 samples', () => {
      const bucket: ContextBucket = { context: 'docker', confidence: 10, samples: 3 };
      const result = scorer.effectiveConfidence(80, bucket);
      // 80*0.6 + 10*0.4 = 48 + 4 = 52
      expect(result).toBe(52);
    });

    it('a strong context-specific bucket can pull effective confidence up even if global is low', () => {
      const bucket: ContextBucket = { context: 'safe-reads', confidence: 100, samples: 10 };
      const result = scorer.effectiveConfidence(40, bucket);
      // 40*0.6 + 100*0.4 = 24 + 40 = 64
      expect(result).toBe(64);
      expect(result).toBeGreaterThan(40);
    });

    it('a weak context-specific bucket can pull effective confidence down even if global is high', () => {
      const bucket: ContextBucket = { context: 'risky-deletes', confidence: 0, samples: 10 };
      const result = scorer.effectiveConfidence(90, bucket);
      // 90*0.6 + 0*0.4 = 54
      expect(result).toBe(54);
      expect(result).toBeLessThan(90);
    });
  });

  describe('integration: global score still works alongside bucket tracking', () => {
    it('global EMA and per-context bucket can diverge for the same skill', () => {
      // "shell" skill: globally mixed results, but great specifically at "git" tasks
      let global = 50;
      let streak = 0;
      let gitBucket: ContextBucket | undefined;

      const events: { success: boolean; context: string }[] = [
        { success: true, context: 'git' },
        { success: false, context: 'docker' },
        { success: true, context: 'git' },
        { success: false, context: 'docker' },
        { success: true, context: 'git' },
      ];

      for (const e of events) {
        const upd = e.success ? scorer.recordSuccess(global, streak) : scorer.recordFailure(global, streak);
        global = upd.confidence;
        streak = upd.streak;
        if (e.context === 'git') {
          gitBucket = scorer.updateBucket(gitBucket, e.success, 'git');
        }
      }

      expect(gitBucket!.confidence).toBeGreaterThan(global);
    });
  });
});
