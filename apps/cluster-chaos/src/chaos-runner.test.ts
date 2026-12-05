import { describe, expect, it } from 'vitest';
import { runDeterministicEcsChaos } from './chaos-runner.js';

describe('TaskWeave Deterministic ECS Chaos Suite', () => {
  it('survives EC2 instance draining and bad-image circuit-breaker rollback with zero resource drift', async () => {
    const runA = await runDeterministicEcsChaos(9001, 30);
    const runB = await runDeterministicEcsChaos(9001, 30);

    expect(runA).toEqual(runB);
    expect(runA.drainedInstances).toBe(1);
    expect(runA.rollbacksTriggered).toBeGreaterThanOrEqual(1);
    expect(runA.resourceViolationCount).toBe(0);
    expect(runA.runningHealthyTasks).toBe(4);
  });
});
