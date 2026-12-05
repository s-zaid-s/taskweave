import {
  DomainError, err, ok, parseClusterName, validateCapacityProviderStrategy,
  type CapacityProviderWeight, type ContainerInstance, type EcsCluster,
  type IEventBus, type InstanceId, type InstanceStatus, type Result,
} from '@taskweave/core';
import type { IClock, IIdGenerator, IUnitOfWork, RegisterInstanceInput } from '@taskweave/ports';

export class ClusterService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly clock: IClock,
    private readonly ids: IIdGenerator,
    private readonly events: IEventBus
  ) {}

  async createCluster(
    rawName: string,
    defaultCapacityProviders: readonly CapacityProviderWeight[] = []
  ): Promise<Result<EcsCluster>> {
    const nameRes = parseClusterName(rawName);
    if (!nameRes.ok) return nameRes;
    const stratRes = validateCapacityProviderStrategy(defaultCapacityProviders);
    if (!stratRes.ok) return stratRes;

    return this.uow.runInTransaction(async (repos) => {
      if (await repos.clusters.findByName(nameRes.value)) {
        return err(new DomainError('CONFLICT', `Cluster "${nameRes.value}" already exists.`));
      }
      const now = this.clock.now();
      const cluster: EcsCluster = {
        name: nameRes.value,
        defaultCapacityProviders: [...defaultCapacityProviders],
        createdAt: now,
      };
      await repos.clusters.save(cluster);
      this.events.publish({ type: 'ClusterCreated', clusterName: cluster.name, at: now });
      return ok(cluster);
    });
  }

  async registerInstance(input: RegisterInstanceInput): Promise<Result<ContainerInstance>> {
    if (input.totalCpu < 256 || input.totalMemoryMiB < 256) {
      return err(new DomainError('VALIDATION_ERROR', 'Instance CPU and memory must be >= 256.'));
    }

    return this.uow.runInTransaction(async (repos) => {
      if (!(await repos.clusters.findByName(input.clusterName))) {
        return err(new DomainError('NOT_FOUND', `Cluster "${input.clusterName}" not found.`));
      }
      const now = this.clock.now();
      const instance: ContainerInstance = {
        id: this.ids.nextId('ci') as InstanceId,
        clusterName: input.clusterName,
        availabilityZone: input.availabilityZone,
        instanceType: input.instanceType.trim(),
        totalCpu: input.totalCpu,
        totalMemoryMiB: input.totalMemoryMiB,
        remainingCpu: input.totalCpu,
        remainingMemoryMiB: input.totalMemoryMiB,
        usedHostPorts: [],
        attributes: { ...(input.attributes ?? {}) },
        status: 'ACTIVE',
        registeredAt: now,
        updatedAt: now,
      };
      await repos.instances.save(instance);
      this.events.publish({ type: 'InstanceRegistered', clusterName: input.clusterName, instanceId: instance.id, at: now });
      return ok(instance);
    });
  }

  async setInstanceStatus(instanceId: InstanceId, status: InstanceStatus): Promise<Result<ContainerInstance>> {
    return this.uow.runInTransaction(async (repos) => {
      const existing = await repos.instances.findById(instanceId);
      if (!existing) return err(new DomainError('NOT_FOUND', `ContainerInstance "${instanceId}" not found.`));

      const now = this.clock.now();
      const updated: ContainerInstance = { ...existing, status, updatedAt: now };
      await repos.instances.save(updated);

      if (status === 'DRAINING') {
        const clusterTasks = await repos.tasks.listByCluster(existing.clusterName);
        for (const task of clusterTasks) {
          if (task.containerInstanceId === instanceId && task.lastStatus !== 'STOPPED') {
            await repos.tasks.save({
              ...task,
              desiredStatus: 'STOPPED',
              stoppingAt: task.stoppingAt ?? now,
              stoppedReason: `Instance ${instanceId} set to DRAINING.`,
            });
          }
        }
        this.events.publish({ type: 'InstanceDrained', clusterName: existing.clusterName, instanceId, at: now });
      }

      return ok(updated);
    });
  }
}
