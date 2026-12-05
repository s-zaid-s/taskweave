import type {
  AvailabilityZone, CapacityProviderWeight, ClusterName, ContainerInstance,
  ContainerSpec, DeploymentConfiguration, EcsCluster, EcsService, EcsTask,
  InstanceId, InstanceStatus, IsoTimestamp, LaunchType, PlacementConstraint,
  PlacementStrategy, Result, ServiceDeployment, ServiceEventRecord, ServiceId,
  TaskDefArn, TaskDefinition, TaskId,
} from '@taskweave/core';

export interface IClock {
  now(): IsoTimestamp;
}

export interface IIdGenerator {
  nextId(prefix: string): string;
}

export interface INetworkGuard {
  install(): void;
  uninstall(): void;
  isActive(): boolean;
}

export interface PlacementCandidate {
  readonly instance: ContainerInstance;
  readonly score: number;
}

export interface IPlacementEngine {
  selectInstance(params: {
    readonly instances: readonly ContainerInstance[];
    readonly existingTasks: readonly EcsTask[];
    readonly taskDef: TaskDefinition;
    readonly serviceId?: ServiceId;
    readonly strategies: readonly PlacementStrategy[];
    readonly constraints: readonly PlacementConstraint[];
  }): Result<ContainerInstance>;
}

export interface RegisterInstanceInput {
  readonly clusterName: ClusterName;
  readonly availabilityZone: AvailabilityZone;
  readonly instanceType: string;
  readonly totalCpu: number;
  readonly totalMemoryMiB: number;
  readonly attributes?: Readonly<Record<string, string>>;
}

export interface RegisterTaskDefInput {
  readonly family: string;
  readonly cpu: number;
  readonly memoryMiB: number;
  readonly launchTypes: readonly LaunchType[];
  readonly containers: readonly ContainerSpec[];
}

export interface CreateServiceInput {
  readonly clusterName: ClusterName;
  readonly name: string;
  readonly taskDefinitionArn: TaskDefArn;
  readonly desiredCount: number;
  readonly launchType: LaunchType;
  readonly capacityProviderStrategy?: readonly CapacityProviderWeight[];
  readonly placementStrategies?: readonly PlacementStrategy[];
  readonly placementConstraints?: readonly PlacementConstraint[];
  readonly deploymentConfig?: DeploymentConfiguration;
  readonly deregistrationDelaySeconds?: number;
}

export interface UpdateServiceInput {
  readonly serviceId: ServiceId;
  readonly taskDefinitionArn?: TaskDefArn;
  readonly desiredCount?: number;
}

export interface RunTaskInput {
  readonly clusterName: ClusterName;
  readonly taskDefinitionArn: TaskDefArn;
  readonly launchType: LaunchType;
  readonly availabilityZone?: AvailabilityZone;
  readonly placementStrategies?: readonly PlacementStrategy[];
  readonly placementConstraints?: readonly PlacementConstraint[];
}

export interface SchedulerTickReport {
  readonly timestamp: IsoTimestamp;
  readonly servicesReconciled: number;
  readonly tasksStarted: number;
  readonly tasksStopped: number;
  readonly rollbacksTriggered: number;
}

export interface ITaskWeaveClient {
  createCluster(name: string, defaultCapacityProviders?: readonly CapacityProviderWeight[]): Promise<Result<EcsCluster>>;
  registerInstance(input: RegisterInstanceInput): Promise<Result<ContainerInstance>>;
  setInstanceStatus(instanceId: InstanceId, status: InstanceStatus): Promise<Result<ContainerInstance>>;
  listInstances(clusterName: ClusterName): Promise<readonly ContainerInstance[]>;
  registerTaskDefinition(input: RegisterTaskDefInput): Promise<Result<TaskDefinition>>;
  runTask(input: RunTaskInput): Promise<Result<EcsTask>>;
  stopTask(taskId: TaskId, reason: string): Promise<Result<EcsTask>>;
  listTasks(clusterName: ClusterName): Promise<readonly EcsTask[]>;
  createService(input: CreateServiceInput): Promise<Result<EcsService>>;
  updateService(input: UpdateServiceInput): Promise<Result<EcsService>>;
  listDeployments(serviceId: ServiceId): Promise<readonly ServiceDeployment[]>;
  listServiceEvents(serviceId: ServiceId): Promise<readonly ServiceEventRecord[]>;
  reconcileClusterTick(clusterName: ClusterName, deltaSeconds: number): Promise<Result<SchedulerTickReport>>;
}
