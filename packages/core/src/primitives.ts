declare const brand: unique symbol;
export type Brand<T, Name extends string> = T & { readonly [brand]: Name };

export type ClusterName = Brand<string, 'ClusterName'>;
export type InstanceId = Brand<string, 'InstanceId'>;
export type TaskDefArn = Brand<string, 'TaskDefArn'>;
export type TaskFamily = Brand<string, 'TaskFamily'>;
export type TaskId = Brand<string, 'TaskId'>;
export type ServiceId = Brand<string, 'ServiceId'>;
export type DeploymentId = Brand<string, 'DeploymentId'>;
export type AvailabilityZone = Brand<string, 'AvailabilityZone'>;
export type CapacityProviderName = Brand<string, 'CapacityProviderName'>;
export type IsoTimestamp = Brand<string, 'IsoTimestamp'>;

export type LaunchType = 'EC2' | 'FARGATE' | 'FARGATE_SPOT';
export type InstanceStatus = 'ACTIVE' | 'DRAINING' | 'DEREGISTERED';
export type TaskStatus = 'PROVISIONING' | 'PENDING' | 'RUNNING' | 'DEACTIVATING' | 'STOPPING' | 'STOPPED';
export type HealthStatus = 'UNKNOWN' | 'HEALTHY' | 'UNHEALTHY';
export type DeploymentStatus = 'PRIMARY' | 'ACTIVE' | 'INACTIVE';
export type RolloutState = 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
export type PlacementStrategyType = 'binpack' | 'spread' | 'random';
export type PlacementField = 'cpu' | 'memory' | 'attribute:ecs.availability-zone' | 'instanceId';
export type PlacementConstraintType = 'distinctInstance' | 'memberOf';
