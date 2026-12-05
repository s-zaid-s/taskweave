import { describe, expect, it } from 'vitest';
import type {
  AvailabilityZone, ClusterName, DeploymentId, EcsService, EcsTask,
  IsoTimestamp, ServiceDeployment, ServiceId, TaskDefArn, TaskId,
} from '@taskweave/core';
import { DEFAULT_DEPLOYMENT_CONFIG, planRollingDeploymentStep } from './rolling-scheduler.js';

describe('Rolling Deployment Scheduler & Circuit Breaker', () => {
  const now = '2026-12-04T12:00:00.000Z' as IsoTimestamp;

  const service: EcsService = {
    id: 'svc_1' as ServiceId,
    clusterName: 'prod' as ClusterName,
    name: 'payments',
    desiredCount: 4,
    taskDefinitionArn: 'arn:ecs:task-def/payments:2' as TaskDefArn,
    lastCompletedTaskDefinitionArn: 'arn:ecs:task-def/payments:1' as TaskDefArn,
    launchType: 'FARGATE',
    capacityProviderStrategy: [],
    placementStrategies: [],
    placementConstraints: [],
    deploymentConfig: DEFAULT_DEPLOYMENT_CONFIG,
    deregistrationDelaySeconds: 10,
    createdAt: now,
    updatedAt: now,
  };

  const primary: ServiceDeployment = {
    id: 'dep_2' as DeploymentId,
    serviceId: service.id,
    taskDefinitionArn: 'arn:ecs:task-def/payments:2' as TaskDefArn,
    status: 'PRIMARY',
    rolloutState: 'IN_PROGRESS',
    desiredCount: 4,
    runningCount: 0,
    pendingCount: 0,
    failedTasks: 0,
    createdAt: now,
    updatedAt: now,
  };

  const oldDep: ServiceDeployment = {
    ...primary,
    id: 'dep_1' as DeploymentId,
    taskDefinitionArn: 'arn:ecs:task-def/payments:1' as TaskDefArn,
    status: 'ACTIVE',
    runningCount: 4,
  };

  const makeRunningTask = (id: string, depId: DeploymentId): EcsTask => ({
    id: id as TaskId,
    clusterName: 'prod' as ClusterName,
    serviceId: service.id,
    deploymentId: depId,
    taskDefinitionArn: 'arn:ecs:task-def/payments:1' as TaskDefArn,
    launchType: 'FARGATE',
    availabilityZone: 'eu-west-2a' as AvailabilityZone,
    cpu: 256,
    memoryMiB: 512,
    hostPorts: [],
    lastStatus: 'RUNNING',
    desiredStatus: 'RUNNING',
    healthStatus: 'HEALTHY',
    startupSeconds: 5,
    failHealthCheck: false,
    createdAt: now,
    startedAt: now,
  });

  it('launches new revision tasks up to maximumPercent without stopping healthy old tasks below minimumHealthyPercent', () => {
    const tasks = ['t1', 't2', 't3', 't4'].map((id) => makeRunningTask(id, oldDep.id));
    const plan = planRollingDeploymentStep({
      service,
      primaryDeployment: primary,
      activeDeployments: [oldDep],
      serviceTasks: tasks,
    });
    expect(plan.tasksToLaunchForPrimary).toBe(4);
    expect(plan.taskIdsToStop).toHaveLength(0);
    expect(plan.circuitBreakerTripped).toBe(false);
  });

  it('trips deployment circuit breaker once failedTasks reaches failure threshold', () => {
    const plan = planRollingDeploymentStep({
      service,
      primaryDeployment: { ...primary, failedTasks: 3 },
      activeDeployments: [oldDep],
      serviceTasks: [],
    });
    expect(plan.circuitBreakerTripped).toBe(true);
    expect(plan.tasksToLaunchForPrimary).toBe(0);
  });
});
