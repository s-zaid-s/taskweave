import type { AvailabilityZone, ContainerInstance, EcsTask, TaskId } from '@taskweave/core';

export interface AzDistribution {
  readonly countsByAz: ReadonlyMap<AvailabilityZone, number>;
  readonly maxImbalance: number;
  readonly balanced: boolean;
}

export interface AzRebalanceAction {
  readonly taskIdToDrain: TaskId;
  readonly fromAz: AvailabilityZone;
  readonly targetAz: AvailabilityZone;
}

export function computeAzDistribution(
  activeAzs: readonly AvailabilityZone[],
  tasks: readonly EcsTask[]
): AzDistribution {
  const counts = new Map<AvailabilityZone, number>();
  for (const az of activeAzs) counts.set(az, 0);

  for (const task of tasks) {
    if (task.lastStatus === 'STOPPED' || task.desiredStatus === 'STOPPED') continue;
    counts.set(task.availabilityZone, (counts.get(task.availabilityZone) ?? 0) + 1);
  }

  const values = [...counts.values()];
  if (values.length <= 1) return { countsByAz: counts, maxImbalance: 0, balanced: true };

  const maxImbalance = Math.max(...values) - Math.min(...values);
  return { countsByAz: counts, maxImbalance, balanced: maxImbalance <= 1 };
}

export function planAzRebalanceStep(
  instances: readonly ContainerInstance[],
  serviceTasks: readonly EcsTask[]
): AzRebalanceAction | null {
  const activeAzs = [...new Set(
    instances.filter((i) => i.status === 'ACTIVE').map((i) => i.availabilityZone)
  )].sort();
  if (activeAzs.length <= 1) return null;

  const liveTasks = serviceTasks.filter(
    (t) => t.lastStatus === 'RUNNING' && t.desiredStatus === 'RUNNING' && t.healthStatus === 'HEALTHY'
  );
  const dist = computeAzDistribution(activeAzs, liveTasks);
  if (dist.balanced) return null;

  let heaviestAz = activeAzs[0]!;
  let lightestAz = activeAzs[0]!;
  for (const az of activeAzs) {
    const count = dist.countsByAz.get(az) ?? 0;
    if (count > (dist.countsByAz.get(heaviestAz) ?? 0)) heaviestAz = az;
    if (count < (dist.countsByAz.get(lightestAz) ?? 0)) lightestAz = az;
  }

  const victim = liveTasks.find((t) => t.availabilityZone === heaviestAz);
  if (!victim) return null;
  return { taskIdToDrain: victim.id, fromAz: heaviestAz, targetAz: lightestAz };
}
