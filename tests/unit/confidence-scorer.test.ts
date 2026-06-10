import { describe, it, expect, beforeEach } from 'vitest';
import { ConfidenceScorer } from '../../packages/mastery/src/confidence-scorer';

describe('ConfidenceScorer', () => {
  let scorer: ConfidenceScorer;

  beforeEach(() => {
    scorer = new ConfidenceScorer();
  });

  it('should increase confidence on success', () => {
    const result = scorer.recordSuccess(50, 0);
    expect(result.confidence).toBeGreaterThan(50);
    expect(result.streak).toBe(1);
  });

  it('should decrease confidence on failure', () => {
    const result = scorer.recordFailure(70, 0);
    expect(result.confidence).toBeLessThan(70);
    expect(result.streak).toBe(-1);
  });

  it('should reach at least 70 after 10 successes from 50', () => {
    let confidence = 50;
    let streak = 0;
    for (let i = 0; i < 10; i++) {
      const result = scorer.recordSuccess(confidence, streak);
      confidence = result.confidence;
      streak = result.streak;
    }
    expect(confidence).toBeGreaterThanOrEqual(70);
  });

  it('should drop below 45 after 10 failures from 70', () => {
    let confidence = 70;
    let streak = 0;
    for (let i = 0; i < 10; i++) {
      const result = scorer.recordFailure(confidence, streak);
      confidence = result.confidence;
      streak = result.streak;
    }
    expect(confidence).toBeLessThan(45);
  });

  it('should increment streak correctly on consecutive successes', () => {
    let streak = 0;
    const r1 = scorer.recordSuccess(50, streak);
    expect(r1.streak).toBe(1);
    const r2 = scorer.recordSuccess(50, r1.streak);
    expect(r2.streak).toBe(2);
    const r3 = scorer.recordSuccess(50, r2.streak);
    expect(r3.streak).toBe(3);
  });

  it('should decrement streak correctly on consecutive failures', () => {
    let streak = 0;
    const r1 = scorer.recordFailure(50, streak);
    expect(r1.streak).toBe(-1);
    const r2 = scorer.recordFailure(50, r1.streak);
    expect(r2.streak).toBe(-2);
  });

  it('should reset streak when direction changes', () => {
    const r1 = scorer.recordSuccess(50, -3);
    expect(r1.streak).toBe(1);

    const r2 = scorer.recordFailure(50, 5);
    expect(r2.streak).toBe(-1);
  });

  it('should never go below 0', () => {
    let confidence = 10;
    let streak = 0;
    for (let i = 0; i < 20; i++) {
      const result = scorer.recordFailure(confidence, streak);
      confidence = result.confidence;
      streak = result.streak;
    }
    expect(confidence).toBeGreaterThanOrEqual(0);
  });

  it('should never go above 100', () => {
    let confidence = 95;
    let streak = 0;
    for (let i = 0; i < 20; i++) {
      const result = scorer.recordSuccess(confidence, streak);
      confidence = result.confidence;
      streak = result.streak;
    }
    expect(confidence).toBeLessThanOrEqual(100);
  });
});
