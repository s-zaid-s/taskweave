import { describe, expect, it } from 'vitest';
import type {
  AvailabilityZone, ClusterName, ContainerInstance, EcsTask,
  InstanceId, IsoTimestamp, ServiceId, TaskDefArn, TaskId,
} from '@taskweave/core';
import { computeAzDistribution, planAzRebalanceStep } from './az-rebalancer.js';
import { verifyClusterResourceInvariants } from './invariants.js';

describe('AZ Rebalancer & Resource Invariants', () => {
  const now = '2026-12-04T12:00:00.000Z' as IsoTimestamp;

  const makeInst = (id: string, az: string, remCpu: number, remMem: number): ContainerInstance => ({
    id: id as InstanceId,
    clusterName: 'prod' as ClusterName,
    availabilityZone: az as AvailabilityZone,
    instanceType: 'c6i.large',
    totalCpu: 2048,
    totalMemoryMiB: 4096,
    remainingCpu: remCpu,
    remainingMemoryMiB: remMem,
    usedHostPorts: [],
    attributes: {},
    status: 'ACTIVE',
    registeredAt: now,
    updatedAt: now,
  });

  const makeTask = (id: string, az: string, instId: string): EcsTask => ({
    id: id as TaskId,
    clusterName: 'prod' as ClusterName,
    serviceId: 'svc_1' as ServiceId,
    taskDefinitionArn: 'arn:ecs:task-def/app:1' as TaskDefArn,
    launchType: 'EC2',
    containerInstanceId: instId as InstanceId,
    availabilityZone: az as AvailabilityZone,
    cpu: 512,
    memoryMiB: 1024,
    hostPorts: [],
    lastStatus: 'RUNNING',
    desiredStatus: 'RUNNING',
    healthStatus: 'HEALTHY',
    startupSeconds: 5,
    failHealthCheck: false,
    createdAt: now,
    startedAt: now,
  });

  it('detects AZ imbalance and selects a task to drain from the heaviest zone', () => {
    const instances = [
      makeInst('i_a', 'eu-west-2a', 512, 1024),
      makeInst('i_b', 'eu-west-2b', 2048, 4096),
    ];
    const tasks = [
      makeTask('t1', 'eu-west-2a', 'i_a'),
      makeTask('t2', 'eu-west-2a', 'i_a'),
      makeTask('t3', 'eu-west-2a', 'i_a'),
    ];

    const dist = computeAzDistribution(['eu-west-2a' as AvailabilityZone, 'eu-west-2b' as AvailabilityZone], tasks);
    expect(dist.balanced).toBe(false);
    expect(dist.maxImbalance).toBe(3);

    const action = planAzRebalanceStep(instances, tasks);
    expect(action?.fromAz).toBe('eu-west-2a');
    expect(action?.targetAz).toBe('eu-west-2b');
    expect(verifyClusterResourceInvariants(instances, tasks)).toHaveLength(0);
  });

  it('flags CPU conservation violations when remaining capacity drifts', () => {
    const drifted = [makeInst('i_a', 'eu-west-2a', 1900, 3072)];
    const tasks = [makeTask('t1', 'eu-west-2a', 'i_a')];
    const violations = verifyClusterResourceInvariants(drifted, tasks);
    expect(violations.some((v) => v.invariant === 'CPU_CONSERVATION')).toBe(true);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.instanceId).toBe('i_a');
    expect(planAzRebalanceStep(drifted, tasks)).toBeNull();
  });
});
