import type { AvailabilityZone, ClusterName } from '@taskweave/core';
import { createOfflineTaskWeaveClient } from '@taskweave/client';
import { verifyClusterResourceInvariants } from '@taskweave/placement-engine';
import { InMemoryEcsStore, ManualClock, OfflineNetworkGuard } from '@taskweave/storage-offline';

export interface EcsChaosReport {
  readonly seed: number;
  readonly ticksExecuted: number;
  readonly runningHealthyTasks: number;
  readonly rollbacksTriggered: number;
  readonly drainedInstances: number;
  readonly resourceViolationCount: number;
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function runDeterministicEcsChaos(
  seed = 20261204,
  totalTicks = 30
): Promise<EcsChaosReport> {
  const guard = new OfflineNetworkGuard();
  guard.install();
  try {
    const rng = createMulberry32(seed);
    const clock = new ManualClock('2026-12-04T08:00:00.000Z');
    const store = new InMemoryEcsStore();
    const client = createOfflineTaskWeaveClient({ clock, store });

    const cluster = 'chaos-ecs' as ClusterName;
    await client.createCluster(cluster);

    const azs: readonly AvailabilityZone[] = [
      'eu-west-2a' as AvailabilityZone,
      'eu-west-2b' as AvailabilityZone,
      'eu-west-2c' as AvailabilityZone,
    ];
    const instanceIds = [];
    for (let i = 0; i < 6; i++) {
      const reg = await client.registerInstance({
        clusterName: cluster,
        availabilityZone: azs[i % azs.length]!,
        instanceType: 'm6i.xlarge',
        totalCpu: 4096,
        totalMemoryMiB: 8192,
      });
      if (!reg.ok) throw reg.error;
      instanceIds.push(reg.value.id);
    }

    const v1 = await client.registerTaskDefinition({
      family: 'billing-worker',
      cpu: 512,
      memoryMiB: 1024,
      launchTypes: ['EC2'],
      containers: [{ name: 'worker', image: 'billing:1', cpu: 512, memoryMiB: 1024, essential: true, hostPorts: [], startupSeconds: 5 }],
    });
    const v2Bad = await client.registerTaskDefinition({
      family: 'billing-worker',
      cpu: 512,
      memoryMiB: 1024,
      launchTypes: ['EC2'],
      containers: [{ name: 'worker', image: 'billing:2-bad', cpu: 512, memoryMiB: 1024, essential: true, hostPorts: [], startupSeconds: 5, failHealthCheck: true }],
    });
    if (!v1.ok || !v2Bad.ok) throw new Error('Task definitions failed.');

    const svc = await client.createService({
      clusterName: cluster,
      name: 'billing',
      taskDefinitionArn: v1.value.arn,
      desiredCount: 4,
      launchType: 'EC2',
      placementStrategies: [
        { type: 'spread', field: 'attribute:ecs.availability-zone' },
        { type: 'binpack', field: 'memory' },
      ],
      deregistrationDelaySeconds: 5,
    });
    if (!svc.ok) throw svc.error;

    let rollbacksTriggered = 0;
    let drainedInstances = 0;

    for (let tick = 0; tick < totalTicks; tick++) {
      clock.advanceSeconds(10);

      if (tick === 6) {
        const victimIdx = Math.floor(rng() * instanceIds.length);
        await client.setInstanceStatus(instanceIds[victimIdx]!, 'DRAINING');
        drainedInstances += 1;
      }

      if (tick === 11) {
        await client.updateService({ serviceId: svc.value.id, taskDefinitionArn: v2Bad.value.arn });
      }

      const res = await client.reconcileClusterTick(cluster, 10);
      if (res.ok) rollbacksTriggered += res.value.rollbacksTriggered;
    }

    const instances = await client.listInstances(cluster);
    const tasks = await client.listTasks(cluster);
    const violations = verifyClusterResourceInvariants(instances, tasks);
    const runningHealthyTasks = tasks.filter(
      (t) => t.lastStatus === 'RUNNING' && t.healthStatus === 'HEALTHY'
    ).length;

    return {
      seed,
      ticksExecuted: totalTicks,
      runningHealthyTasks,
      rollbacksTriggered,
      drainedInstances,
      resourceViolationCount: violations.length,
    };
  } finally {
    guard.uninstall();
  }
}
