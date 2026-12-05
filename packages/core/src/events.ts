import type {
  ClusterName, DeploymentId, InstanceId, IsoTimestamp, ServiceId, TaskDefArn, TaskId,
} from './primitives.js';

export type DomainEvent =
  | { type: 'ClusterCreated'; clusterName: ClusterName; at: IsoTimestamp }
  | { type: 'InstanceRegistered'; clusterName: ClusterName; instanceId: InstanceId; at: IsoTimestamp }
  | { type: 'InstanceDrained'; clusterName: ClusterName; instanceId: InstanceId; at: IsoTimestamp }
  | { type: 'TaskDefinitionRegistered'; arn: TaskDefArn; at: IsoTimestamp }
  | { type: 'TaskPlaced'; clusterName: ClusterName; taskId: TaskId; instanceId?: InstanceId; at: IsoTimestamp }
  | { type: 'TaskStopped'; clusterName: ClusterName; taskId: TaskId; reason: string; at: IsoTimestamp }
  | { type: 'DeploymentCompleted'; serviceId: ServiceId; deploymentId: DeploymentId; taskDefArn: TaskDefArn; at: IsoTimestamp }
  | { type: 'CircuitBreakerRolledBack'; serviceId: ServiceId; failedDeploymentId: DeploymentId; restoredTaskDefArn: TaskDefArn; at: IsoTimestamp };

export type DomainEventListener = (event: DomainEvent) => void;

export interface IEventBus {
  publish(event: DomainEvent): void;
  subscribe(listener: DomainEventListener): () => void;
}
