import type { ContainerInstance, EcsTask } from '@taskweave/core';

export interface ResourceInvariantViolation {
  readonly instanceId: string;
  readonly invariant: string;
  readonly detail: string;
}

export function verifyClusterResourceInvariants(
  instances: readonly ContainerInstance[],
  tasks: readonly EcsTask[]
): readonly ResourceInvariantViolation[] {
  const violations: ResourceInvariantViolation[] = [];

  for (const inst of instances) {
    const residentTasks = tasks.filter(
      (t) => t.containerInstanceId === inst.id && t.lastStatus !== 'STOPPED'
    );
    const allocatedCpu = residentTasks.reduce((sum, t) => sum + t.cpu, 0);
    const allocatedMem = residentTasks.reduce((sum, t) => sum + t.memoryMiB, 0);

    if (inst.remainingCpu < 0 || inst.remainingMemoryMiB < 0) {
      violations.push({
        instanceId: inst.id,
        invariant: 'NON_NEGATIVE_CAPACITY',
        detail: `Negative remaining capacity cpu=${inst.remainingCpu}, mem=${inst.remainingMemoryMiB}.`,
      });
    }

    if (inst.remainingCpu + allocatedCpu !== inst.totalCpu) {
      violations.push({
        instanceId: inst.id,
        invariant: 'CPU_CONSERVATION',
        detail: `remainingCpu(${inst.remainingCpu}) + allocated(${allocatedCpu}) !== total(${inst.totalCpu}).`,
      });
    }

    if (inst.remainingMemoryMiB + allocatedMem !== inst.totalMemoryMiB) {
      violations.push({
        instanceId: inst.id,
        invariant: 'MEMORY_CONSERVATION',
        detail: `remainingMem(${inst.remainingMemoryMiB}) + allocated(${allocatedMem}) !== total(${inst.totalMemoryMiB}).`,
      });
    }

    const seenPorts = new Set<number>();
    for (const task of residentTasks) {
      for (const port of task.hostPorts) {
        if (seenPorts.has(port)) {
          violations.push({
            instanceId: inst.id,
            invariant: 'UNIQUE_HOST_PORTS',
            detail: `Host port ${port} double-booked on instance ${inst.id}.`,
          });
        }
        seenPorts.add(port);
      }
    }
  }

  return violations;
}
