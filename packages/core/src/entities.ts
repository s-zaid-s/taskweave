import type {
  AvailabilityZone, CapacityProviderName, ClusterName, DeploymentId,
  DeploymentStatus, HealthStatus, InstanceId, InstanceStatus, IsoTimestamp,
  LaunchType, PlacementConstraintType, PlacementField, PlacementStrategyType,
  RolloutState, ServiceId, TaskDefArn, TaskFamily, TaskId, TaskStatus,
} from './primitives.js';

export interface CapacityProviderWeight {
  readonly capacityProvider: CapacityProviderName;
  readonly launchType: LaunchType;
  readonly base: number;
  readonly weight: number;
}

export interface EcsCluster {
  readonly name: ClusterName;
  readonly defaultCapacityProviders: readonly CapacityProviderWeight[];
  readonly createdAt: IsoTimestamp;
}

export interface ContainerInstance {
  readonly id: InstanceId;
  readonly clusterName: ClusterName;
  readonly availabilityZone: AvailabilityZone;
  readonly instanceType: string;
  readonly totalCpu: number;
  readonly totalMemoryMiB: number;
  readonly remainingCpu: number;
  readonly remainingMemoryMiB: number;
  readonly usedHostPorts: readonly number[];
  readonly attributes: Readonly<Record<string, string>>;
  readonly status: InstanceStatus;
  readonly registeredAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface ContainerSpec {
  readonly name: string;
  readonly image: string;
  readonly cpu: number;
  readonly memoryMiB: number;
  readonly essential: boolean;
  readonly hostPorts: readonly number[];
  readonly startupSeconds: number;
  readonly failHealthCheck?: boolean;
}

export interface TaskDefinition {
  readonly arn: TaskDefArn;
  readonly family: TaskFamily;
  readonly revision: number;
  readonly cpu: number;
  readonly memoryMiB: number;
  readonly launchTypes: readonly LaunchType[];
  readonly containers: readonly ContainerSpec[];
  readonly registeredAt: IsoTimestamp;
}

export interface PlacementStrategy {
  readonly type: PlacementStrategyType;
  readonly field?: PlacementField;
}

export interface PlacementConstraint {
  readonly type: PlacementConstraintType;
  readonly attributeName?: string;
  readonly attributeValue?: string;
}

export interface DeploymentCircuitBreaker {
  readonly enable: boolean;
  readonly rollback: boolean;
  readonly failureThresholdOverride?: number;
}

export interface DeploymentConfiguration {
  readonly minimumHealthyPercent: number;
  readonly maximumPercent: number;
  readonly circuitBreaker: DeploymentCircuitBreaker;
}

export interface ServiceDeployment {
  readonly id: DeploymentId;
  readonly serviceId: ServiceId;
  readonly taskDefinitionArn: TaskDefArn;
  readonly status: DeploymentStatus;
  readonly rolloutState: RolloutState;
  readonly desiredCount: number;
  readonly runningCount: number;
  readonly pendingCount: number;
  readonly failedTasks: number;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface EcsService {
  readonly id: ServiceId;
  readonly clusterName: ClusterName;
  readonly name: string;
  readonly desiredCount: number;
  readonly taskDefinitionArn: TaskDefArn;
  readonly lastCompletedTaskDefinitionArn?: TaskDefArn;
  readonly launchType: LaunchType;
  readonly capacityProviderStrategy: readonly CapacityProviderWeight[];
  readonly placementStrategies: readonly PlacementStrategy[];
  readonly placementConstraints: readonly PlacementConstraint[];
  readonly deploymentConfig: DeploymentConfiguration;
  readonly deregistrationDelaySeconds: number;
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

export interface EcsTask {
  readonly id: TaskId;
  readonly clusterName: ClusterName;
  readonly serviceId?: ServiceId;
  readonly deploymentId?: DeploymentId;
  readonly taskDefinitionArn: TaskDefArn;
  readonly launchType: LaunchType;
  readonly capacityProvider?: CapacityProviderName;
  readonly containerInstanceId?: InstanceId;
  readonly availabilityZone: AvailabilityZone;
  readonly cpu: number;
  readonly memoryMiB: number;
  readonly hostPorts: readonly number[];
  readonly lastStatus: TaskStatus;
  readonly desiredStatus: 'RUNNING' | 'STOPPED';
  readonly healthStatus: HealthStatus;
  readonly startupSeconds: number;
  readonly failHealthCheck: boolean;
  readonly stoppedReason?: string;
  readonly createdAt: IsoTimestamp;
  readonly startedAt?: IsoTimestamp;
  readonly stoppingAt?: IsoTimestamp;
  readonly stoppedAt?: IsoTimestamp;
}

export interface ServiceEventRecord {
  readonly serviceId: ServiceId;
  readonly message: string;
  readonly timestamp: IsoTimestamp;
}
