import {
  DomainError, err, ok, parseTaskFamily, validateContainerSpecs,
  type AvailabilityZone, type ClusterName, type ContainerInstance,
  type DeploymentId, type EcsTask, type IEventBus, type LaunchType,
  type PlacementConstraint, type PlacementStrategy, type Result,
  type ServiceId, type TaskDefArn, type TaskDefinition, type TaskId,
} from '@taskweave/core';
import type {
  IClock, IIdGenerator, IPlacementEngine, IRepositoryRegistry,
  IUnitOfWork, RegisterTaskDefInput, RunTaskInput,
} from '@taskweave/ports';
import { collectTaskHostPorts } from '@taskweave/placement-engine';

const DEFAULT_FARGATE_AZS: readonly AvailabilityZone[] = [
  'eu-west-2a' as AvailabilityZone,
  'eu-west-2b' as AvailabilityZone,
  'eu-west-2c' as AvailabilityZone,
];

export class TaskExecutionService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly placement: IPlacementEngine,
    private readonly clock: IClock,
    private readonly ids: IIdGenerator,
    private readonly events: IEventBus
  ) {}

  async registerTaskDefinition(input: RegisterTaskDefInput): Promise<Result<TaskDefinition>> {
    const familyRes = parseTaskFamily(input.family);
    if (!familyRes.ok) return familyRes;
    const contRes = validateContainerSpecs(input.containers, input.cpu, input.memoryMiB);
    if (!contRes.ok) return contRes;

    return this.uow.runInTransaction(async (repos) => {
      const prior = await repos.taskDefs.listByFamily(familyRes.value);
      const revision = (prior[prior.length - 1]?.revision ?? 0) + 1;
      const arn = `arn:taskweave:ecs:task-definition/${familyRes.value}:${revision}` as TaskDefArn;
      const now = this.clock.now();

      const def: TaskDefinition = {
        arn,
        family: familyRes.value,
        revision,
        cpu: input.cpu,
        memoryMiB: input.memoryMiB,
        launchTypes: [...input.launchTypes],
        containers: [...input.containers],
        registeredAt: now,
      };
      await repos.taskDefs.save(def);
      this.events.publish({ type: 'TaskDefinitionRegistered', arn, at: now });
      return ok(def);
    });
  }

  async runTask(input: RunTaskInput): Promise<Result<EcsTask>> {
    return this.uow.runInTransaction((repos) =>
      this.placeAndStartTaskInTx(repos, {
        clusterName: input.clusterName,
        taskDefinitionArn: input.taskDefinitionArn,
        launchType: input.launchType,
        ...(input.availabilityZone ? { availabilityZone: input.availabilityZone } : {}),
        strategies: input.placementStrategies ?? [],
        constraints: input.placementConstraints ?? [],
      })
    );
  }

  async placeAndStartTaskInTx(
    repos: IRepositoryRegistry,
    params: {
      readonly clusterName: ClusterName;
      readonly taskDefinitionArn: TaskDefArn;
      readonly launchType: LaunchType;
      readonly serviceId?: ServiceId;
      readonly deploymentId?: DeploymentId;
      readonly availabilityZone?: AvailabilityZone;
      readonly strategies: readonly PlacementStrategy[];
      readonly constraints: readonly PlacementConstraint[];
    }
  ): Promise<Result<EcsTask>> {
    const cluster = await repos.clusters.findByName(params.clusterName);
    if (!cluster) return err(new DomainError('NOT_FOUND', `Cluster "${params.clusterName}" not found.`));

    const taskDef = await repos.taskDefs.findByArn(params.taskDefinitionArn);
    if (!taskDef) return err(new DomainError('NOT_FOUND', `TaskDefinition "${params.taskDefinitionArn}" not found.`));
    if (!taskDef.launchTypes.includes(params.launchType)) {
      return err(new DomainError('VALIDATION_ERROR', `TaskDefinition "${taskDef.arn}" does not support launchType ${params.launchType}.`));
    }

    const hostPorts = collectTaskHostPorts(taskDef);
    const startupSeconds = Math.max(...taskDef.containers.map((c) => c.startupSeconds), 0);
    const failHealthCheck = taskDef.containers.some((c) => c.essential && c.failHealthCheck);
    const now = this.clock.now();

    let chosenInstance: ContainerInstance | undefined;
    let availabilityZone = params.availabilityZone ?? DEFAULT_FARGATE_AZS[0]!;

    if (params.launchType === 'EC2') {
      const [instances, existingTasks] = await Promise.all([
        repos.instances.listByCluster(params.clusterName),
        repos.tasks.listByCluster(params.clusterName),
      ]);
      const placed = this.placement.selectInstance({
        instances,
        existingTasks,
        taskDef,
        ...(params.serviceId ? { serviceId: params.serviceId } : {}),
        strategies: params.strategies,
        constraints: params.constraints,
      });
      if (!placed.ok) return placed;
      chosenInstance = placed.value;
      availabilityZone = chosenInstance.availabilityZone;

      await repos.instances.save({
        ...chosenInstance,
        remainingCpu: chosenInstance.remainingCpu - taskDef.cpu,
        remainingMemoryMiB: chosenInstance.remainingMemoryMiB - taskDef.memoryMiB,
        usedHostPorts: [...chosenInstance.usedHostPorts, ...hostPorts],
        updatedAt: now,
      });
    } else {
      const existing = await repos.tasks.listByCluster(params.clusterName);
      const liveCount = existing.filter((t) => t.lastStatus !== 'STOPPED').length;
      availabilityZone = params.availabilityZone ?? DEFAULT_FARGATE_AZS[liveCount % DEFAULT_FARGATE_AZS.length]!;
    }

    const task: EcsTask = {
      id: this.ids.nextId('task') as TaskId,
      clusterName: params.clusterName,
      ...(params.serviceId ? { serviceId: params.serviceId } : {}),
      ...(params.deploymentId ? { deploymentId: params.deploymentId } : {}),
      taskDefinitionArn: taskDef.arn,
      launchType: params.launchType,
      ...(chosenInstance ? { containerInstanceId: chosenInstance.id } : {}),
      availabilityZone,
      cpu: taskDef.cpu,
      memoryMiB: taskDef.memoryMiB,
      hostPorts,
      lastStatus: 'PROVISIONING',
      desiredStatus: 'RUNNING',
      healthStatus: 'UNKNOWN',
      startupSeconds,
      failHealthCheck,
      createdAt: now,
    };

    await repos.tasks.save(task);
    this.events.publish({
      type: 'TaskPlaced',
      clusterName: params.clusterName,
      taskId: task.id,
      ...(chosenInstance ? { instanceId: chosenInstance.id } : {}),
      at: now,
    });
    return ok(task);
  }

  async releaseTaskResourcesInTx(repos: IRepositoryRegistry, task: EcsTask): Promise<void> {
    if (!task.containerInstanceId) return;
    const inst = await repos.instances.findById(task.containerInstanceId);
    if (!inst) return;
    const freedPorts = new Set(task.hostPorts);
    await repos.instances.save({
      ...inst,
      remainingCpu: inst.remainingCpu + task.cpu,
      remainingMemoryMiB: inst.remainingMemoryMiB + task.memoryMiB,
      usedHostPorts: inst.usedHostPorts.filter((p) => !freedPorts.has(p)),
      updatedAt: this.clock.now(),
    });
  }

  async stopTask(taskId: TaskId, reason: string): Promise<Result<EcsTask>> {
    return this.uow.runInTransaction(async (repos) => {
      const task = await repos.tasks.findById(taskId);
      if (!task) return err(new DomainError('NOT_FOUND', `Task "${taskId}" not found.`));
      if (task.lastStatus === 'STOPPED') return ok(task);

      const now = this.clock.now();
      const stopped: EcsTask = {
        ...task,
        lastStatus: 'STOPPED',
        desiredStatus: 'STOPPED',
        stoppedReason: reason,
        stoppedAt: now,
      };
      await repos.tasks.save(stopped);
      await this.releaseTaskResourcesInTx(repos, task);
      this.events.publish({ type: 'TaskStopped', clusterName: task.clusterName, taskId, reason, at: now });
      return ok(stopped);
    });
  }
}
