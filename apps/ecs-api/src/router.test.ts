import { describe, expect, it } from 'vitest';
import type { AvailabilityZone, ClusterName } from '@taskweave/core';
import { createOfflineTaskWeaveClient, TaskWeaveHttpClient, type HttpResponse } from '@taskweave/client';
import { ManualClock, OfflineNetworkGuard } from '@taskweave/storage-offline';
import { createTaskWeaveRouter } from './router.js';

describe('TaskWeave ECS Control Plane API (In-Process Offline)', () => {
  it('completes a healthy rolling deployment and auto-rolls back a failing revision via circuit breaker', async () => {
    const guard = new OfflineNetworkGuard();
    guard.install();
    try {
      const clock = new ManualClock('2026-12-04T12:00:00.000Z');
      const router = createTaskWeaveRouter(createOfflineTaskWeaveClient({ clock }));
      const client = new TaskWeaveHttpClient({
        request: async <T>(method: 'GET' | 'POST', path: string, body?: unknown) =>
          (await router({ method, url: path, body })) as HttpResponse<T>,
      });

      const cluster = 'prod-london' as ClusterName;
      await client.createCluster(cluster);
      await client.registerInstance({ clusterName: cluster, availabilityZone: 'eu-west-2a' as AvailabilityZone, instanceType: 'c6i.xlarge', totalCpu: 4096, totalMemoryMiB: 8192 });
      await client.registerInstance({ clusterName: cluster, availabilityZone: 'eu-west-2b' as AvailabilityZone, instanceType: 'c6i.xlarge', totalCpu: 4096, totalMemoryMiB: 8192 });

      const v1 = await client.registerTaskDefinition({
        family: 'checkout-api',
        cpu: 512,
        memoryMiB: 1024,
        launchTypes: ['EC2'],
        containers: [{ name: 'web', image: 'checkout:v1', cpu: 512, memoryMiB: 1024, essential: true, hostPorts: [], startupSeconds: 5 }],
      });
      const v2Bad = await client.registerTaskDefinition({
        family: 'checkout-api',
        cpu: 512,
        memoryMiB: 1024,
        launchTypes: ['EC2'],
        containers: [{ name: 'web', image: 'checkout:v2-broken', cpu: 512, memoryMiB: 1024, essential: true, hostPorts: [], startupSeconds: 5, failHealthCheck: true }],
      });
      expect(v1.ok && v2Bad.ok).toBe(true);
      if (!v1.ok || !v2Bad.ok) return;

      const svc = await client.createService({
        clusterName: cluster,
        name: 'checkout',
        taskDefinitionArn: v1.value.arn,
        desiredCount: 2,
        launchType: 'EC2',
        deregistrationDelaySeconds: 5,
      });
      expect(svc.ok).toBe(true);
      if (!svc.ok) return;

      for (let i = 0; i < 4; i++) {
        clock.advanceSeconds(10);
        await client.reconcileClusterTick(cluster, 10);
      }

      const depsAfterV1 = await client.listDeployments(svc.value.id);
      expect(depsAfterV1.some((d) => d.taskDefinitionArn === v1.value.arn && d.rolloutState === 'COMPLETED')).toBe(true);

      await client.updateService({ serviceId: svc.value.id, taskDefinitionArn: v2Bad.value.arn });
      let rolledBack = false;
      for (let i = 0; i < 12; i++) {
        clock.advanceSeconds(10);
        const tick = await client.reconcileClusterTick(cluster, 10);
        if (tick.ok && tick.value.rollbacksTriggered > 0) rolledBack = true;
      }
      expect(rolledBack).toBe(true);
    } finally {
      guard.uninstall();
    }
  });
});
