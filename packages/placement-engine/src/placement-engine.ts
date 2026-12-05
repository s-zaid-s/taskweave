import {
  DomainError, err, ok,
  type CapacityProviderWeight, type ContainerInstance, type EcsTask,
  type PlacementConstraint, type PlacementStrategy, type Result,
  type ServiceId, type TaskDefinition,
} from '@taskweave/core';
import type { IPlacementEngine } from '@taskweave/ports';

export function collectTaskHostPorts(taskDef: TaskDefinition): readonly number[] {
  const ports = new Set<number>();
  for (const container of taskDef.containers) {
    for (const port of container.hostPorts) {
      if (port > 0) ports.add(port);
    }
  }
  return [...ports];
}

function fitsResources(instance: ContainerInstance, taskDef: TaskDefinition, ports: readonly number[]): boolean {
  if (instance.status !== 'ACTIVE') return false;
  if (instance.remainingCpu < taskDef.cpu) return false;
  if (instance.remainingMemoryMiB < taskDef.memoryMiB) return false;
  for (const port of ports) {
    if (instance.usedHostPorts.includes(port)) return false;
  }
  return true;
}

function matchesConstraints(
  instance: ContainerInstance,
  constraints: readonly PlacementConstraint[],
  existingTasks: readonly EcsTask[],
  serviceId: ServiceId | undefined
): boolean {
  for (const constraint of constraints) {
    if (constraint.type === 'distinctInstance' && serviceId) {
      const hasRunning = existingTasks.some(
        (t) =>
          t.serviceId === serviceId &&
          t.containerInstanceId === instance.id &&
          t.lastStatus !== 'STOPPED'
      );
      if (hasRunning) return false;
    }

    if (constraint.type === 'memberOf' && constraint.attributeName && constraint.attributeValue) {
      if (constraint.attributeName === 'ecs.availability-zone') {
        if (instance.availabilityZone !== constraint.attributeValue) return false;
      } else if (instance.attributes[constraint.attributeName] !== constraint.attributeValue) {
        return false;
      }
    }
  }
  return true;
}

function compareByStrategy(
  a: ContainerInstance,
  b: ContainerInstance,
  strategy: PlacementStrategy,
  activeTasks: readonly EcsTask[]
): number {
  if (strategy.type === 'binpack') {
    if (strategy.field === 'cpu') {
      return a.remainingCpu - b.remainingCpu;
    }
    return a.remainingMemoryMiB - b.remainingMemoryMiB;
  }

  if (strategy.type === 'spread') {
    if (strategy.field === 'attribute:ecs.availability-zone') {
      const countA = activeTasks.filter((t) => t.availabilityZone === a.availabilityZone).length;
      const countB = activeTasks.filter((t) => t.availabilityZone === b.availabilityZone).length;
      return countA - countB;
    }
    const countA = activeTasks.filter((t) => t.containerInstanceId === a.id).length;
    const countB = activeTasks.filter((t) => t.containerInstanceId === b.id).length;
    return countA - countB;
  }

  return a.id.localeCompare(b.id);
}

export class EcsTaskPlacementEngine implements IPlacementEngine {
  selectInstance(params: {
    readonly instances: readonly ContainerInstance[];
    readonly existingTasks: readonly EcsTask[];
    readonly taskDef: TaskDefinition;
    readonly serviceId?: ServiceId;
    readonly strategies: readonly PlacementStrategy[];
    readonly constraints: readonly PlacementConstraint[];
  }): Result<ContainerInstance> {
    const requiredPorts = collectTaskHostPorts(params.taskDef);
    const activeTasks = params.existingTasks.filter(
      (t) => t.lastStatus !== 'STOPPED' && (!params.serviceId || t.serviceId === params.serviceId)
    );

    const eligible = params.instances.filter(
      (inst) =>
        fitsResources(inst, params.taskDef, requiredPorts) &&
        matchesConstraints(inst, params.constraints, params.existingTasks, params.serviceId)
    );

    if (eligible.length === 0) {
      return err(
        new DomainError(
          'INSUFFICIENT_CAPACITY',
          `No ACTIVE container instance satisfies ${params.taskDef.cpu} CPU, ${params.taskDef.memoryMiB} MiB memory, and placement constraints.`
        )
      );
    }

    const effectiveStrategies: readonly PlacementStrategy[] =
      params.strategies.length > 0
        ? params.strategies
        : [{ type: 'spread', field: 'attribute:ecs.availability-zone' }, { type: 'binpack', field: 'memory' }];

    const sorted = [...eligible].sort((a, b) => {
      for (const strategy of effectiveStrategies) {
        const cmp = compareByStrategy(a, b, strategy, activeTasks);
        if (cmp !== 0) return cmp;
      }
      return a.id.localeCompare(b.id);
    });

    return ok(sorted[0]!);
  }
}

export function allocateCapacityProviders(
  desiredCount: number,
  strategy: readonly CapacityProviderWeight[]
): ReadonlyMap<CapacityProviderWeight['capacityProvider'], number> {
  const counts = new Map<CapacityProviderWeight['capacityProvider'], number>();
  if (desiredCount <= 0 || strategy.length === 0) return counts;

  let remaining = desiredCount;
  for (const item of strategy) {
    if (item.base > 0 && remaining > 0) {
      const assigned = Math.min(remaining, item.base);
      counts.set(item.capacityProvider, assigned);
      remaining -= assigned;
    } else {
      counts.set(item.capacityProvider, 0);
    }
  }

  if (remaining <= 0) return counts;

  const totalWeight = strategy.reduce((sum, s) => sum + s.weight, 0);
  if (totalWeight <= 0) return counts;

  const remainders: { readonly provider: CapacityProviderWeight['capacityProvider']; readonly frac: number }[] = [];
  let distributed = 0;

  for (const item of strategy) {
    const exact = (remaining * item.weight) / totalWeight;
    const whole = Math.floor(exact);
    counts.set(item.capacityProvider, (counts.get(item.capacityProvider) ?? 0) + whole);
    distributed += whole;
    remainders.push({ provider: item.capacityProvider, frac: exact - whole });
  }

  let leftover = remaining - distributed;
  remainders.sort((a, b) => b.frac - a.frac || a.provider.localeCompare(b.provider));
  for (let i = 0; i < leftover; i++) {
    const target = remainders[i % remainders.length]!;
    counts.set(target.provider, (counts.get(target.provider) ?? 0) + 1);
  }

  return counts;
}
