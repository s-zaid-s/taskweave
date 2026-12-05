import { describe, expect, it } from 'vitest';
import type {
  AvailabilityZone, CapacityProviderName, ClusterName, ContainerInstance,
  InstanceId, IsoTimestamp, TaskDefArn, TaskDefinition, TaskFamily,
} from '@taskweave/core';
import { allocateCapacityProviders, EcsTaskPlacementEngine } from './placement-engine.js';

describe('EcsTaskPlacementEngine', () => {
  const engine = new EcsTaskPlacementEngine();
  const now = '2026-12-04T12:00:00.000Z' as IsoTimestamp;

  const taskDef: TaskDefinition = {
    arn: 'arn:ecs:task-def/api:1' as TaskDefArn,
    family: 'api' as TaskFamily,
    revision: 1,
    cpu: 512,
    memoryMiB: 1024,
    launchTypes: ['EC2'],
    containers: [{ name: 'app', image: 'api:1', cpu: 512, memoryMiB: 1024, essential: true, hostPorts: [8080], startupSeconds: 5 }],
    registeredAt: now,
  };

  const makeInstance = (id: string, az: string, remCpu: number, remMem: number, usedPorts: number[] = []): ContainerInstance => ({
    id: id as InstanceId,
    clusterName: 'prod' as ClusterName,
    availabilityZone: az as AvailabilityZone,
    instanceType: 'm6i.large',
    totalCpu: 2048,
    totalMemoryMiB: 8192,
    remainingCpu: remCpu,
    remainingMemoryMiB: remMem,
    usedHostPorts: usedPorts,
    attributes: { tier: 'web' },
    status: 'ACTIVE',
    registeredAt: now,
    updatedAt: now,
  });

  it('packs tasks tightly onto the smallest fitting instance under binpack and respects port collisions', () => {
    const i1 = makeInstance('i_1', 'eu-west-2a', 2048, 8192);
    const i2 = makeInstance('i_2', 'eu-west-2b', 512, 1024);
    const i3 = makeInstance('i_3', 'eu-west-2c', 512, 1024, [8080]);

    const picked = engine.selectInstance({
      instances: [i1, i2, i3],
      existingTasks: [],
      taskDef,
      strategies: [{ type: 'binpack', field: 'memory' }],
      constraints: [],
    });
    expect(picked.ok).toBe(true);
    if (picked.ok) expect(picked.value.id).toBe('i_2');
  });

  it('splits desired tasks accurately across base and weighted capacity providers', () => {
    const allocation = allocateCapacityProviders(10, [
      { capacityProvider: 'FARGATE' as CapacityProviderName, launchType: 'FARGATE', base: 2, weight: 1 },
      { capacityProvider: 'FARGATE_SPOT' as CapacityProviderName, launchType: 'FARGATE_SPOT', base: 0, weight: 3 },
    ]);
    expect(allocation.get('FARGATE' as CapacityProviderName)).toBe(4);
    expect(allocation.get('FARGATE_SPOT' as CapacityProviderName)).toBe(6);
  });
});
