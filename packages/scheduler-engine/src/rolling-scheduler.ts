import type {
  DeploymentConfiguration, EcsService, EcsTask, IsoTimestamp, ServiceDeployment, TaskId,
} from '@taskweave/core';

export const DEFAULT_DEPLOYMENT_CONFIG: DeploymentConfiguration = {
  minimumHealthyPercent: 100,
  maximumPercent: 200,
  circuitBreaker: { enable: true, rollback: true },
};

export interface RollingPlan {
  readonly tasksToLaunchForPrimary: number;
  readonly taskIdsToStop: readonly TaskId[];
  readonly primaryCompleted: boolean;
  readonly circuitBreakerTripped: boolean;
}

export function computeCircuitBreakerThreshold(
  desiredCount: number,
  override?: number
): number {
  if (override !== undefined && override >= 1) return override;
  return Math.max(3, Math.min(200, Math.ceil(desiredCount * 0.5)));
}

export function advanceTaskLifecycle(
  task: EcsTask,
  now: IsoTimestamp,
  deregistrationDelaySeconds: number
): { readonly task: EcsTask; readonly failedHealth: boolean } {
  const nowMs = Date.parse(now);

  if (task.lastStatus === 'STOPPED') {
    return { task, failedHealth: false };
  }

  if (task.desiredStatus === 'STOPPED') {
    if (task.lastStatus === 'RUNNING') {
      return {
        task: { ...task, lastStatus: 'DEACTIVATING', stoppingAt: task.stoppingAt ?? now },
        failedHealth: false,
      };
    }
    const stopMs = task.stoppingAt ? Date.parse(task.stoppingAt) : nowMs;
    if ((nowMs - stopMs) / 1000 >= deregistrationDelaySeconds) {
      return {
        task: { ...task, lastStatus: 'STOPPED', stoppedAt: now },
        failedHealth: false,
      };
    }
    return { task: { ...task, lastStatus: 'STOPPING' }, failedHealth: false };
  }

  if (task.lastStatus === 'PROVISIONING') {
    return { task: { ...task, lastStatus: 'PENDING' }, failedHealth: false };
  }

  if (task.lastStatus === 'PENDING') {
    const createdMs = Date.parse(task.createdAt);
    if ((nowMs - createdMs) / 1000 >= task.startupSeconds) {
      if (task.failHealthCheck) {
        return {
          task: {
            ...task,
            lastStatus: 'STOPPED',
            desiredStatus: 'STOPPED',
            healthStatus: 'UNHEALTHY',
            stoppedReason: 'Essential container failed health check.',
            stoppedAt: now,
          },
          failedHealth: true,
        };
      }
      return {
        task: {
          ...task,
          lastStatus: 'RUNNING',
          healthStatus: 'HEALTHY',
          startedAt: now,
        },
        failedHealth: false,
      };
    }
  }

  return { task, failedHealth: false };
}

export function planRollingDeploymentStep(params: {
  readonly service: EcsService;
  readonly primaryDeployment: ServiceDeployment;
  readonly activeDeployments: readonly ServiceDeployment[];
  readonly serviceTasks: readonly EcsTask[];
}): RollingPlan {
  const { service, primaryDeployment, activeDeployments, serviceTasks } = params;
  const desired = service.desiredCount;
  const minHealthy = Math.floor((desired * service.deploymentConfig.minimumHealthyPercent) / 100);
  const maxAllowed = Math.max(desired, Math.floor((desired * service.deploymentConfig.maximumPercent) / 100));

  const cb = service.deploymentConfig.circuitBreaker;
  if (cb.enable) {
    const threshold = computeCircuitBreakerThreshold(desired, cb.failureThresholdOverride);
    if (primaryDeployment.failedTasks >= threshold) {
      return {
        tasksToLaunchForPrimary: 0,
        taskIdsToStop: [],
        primaryCompleted: false,
        circuitBreakerTripped: true,
      };
    }
  }

  const liveTasks = serviceTasks.filter((t) => t.lastStatus !== 'STOPPED' && t.desiredStatus !== 'STOPPED');
  const primaryTasks = liveTasks.filter((t) => t.deploymentId === primaryDeployment.id);
  const primaryHealthy = primaryTasks.filter((t) => t.lastStatus === 'RUNNING' && t.healthStatus === 'HEALTHY');
  const oldDeploymentIds = new Set(activeDeployments.map((d) => d.id));
  const oldTasks = liveTasks.filter((t) => t.deploymentId !== undefined && oldDeploymentIds.has(t.deploymentId));
  const totalHealthy = liveTasks.filter((t) => t.lastStatus === 'RUNNING' && t.healthStatus === 'HEALTHY').length;

  const taskIdsToStop: TaskId[] = [];
  let projectedHealthy = totalHealthy;
  let projectedTotal = liveTasks.length;

  for (const oldTask of oldTasks) {
    const isHealthy = oldTask.lastStatus === 'RUNNING' && oldTask.healthStatus === 'HEALTHY';
    if (!isHealthy || projectedHealthy - 1 >= minHealthy) {
      taskIdsToStop.push(oldTask.id);
      if (isHealthy) projectedHealthy -= 1;
      projectedTotal -= 1;
    }
  }

  if (primaryTasks.length > desired) {
    const excess = primaryTasks.length - desired;
    for (let i = 0; i < excess; i++) {
      taskIdsToStop.push(primaryTasks[i]!.id);
      projectedTotal -= 1;
    }
  }

  const primaryDeficit = Math.max(0, desired - primaryTasks.length);
  const headroom = Math.max(0, maxAllowed - projectedTotal);
  const tasksToLaunchForPrimary = Math.min(primaryDeficit, headroom);

  const primaryCompleted =
    primaryHealthy.length === desired &&
    oldTasks.length === taskIdsToStop.filter((id) => oldTasks.some((ot) => ot.id === id)).length &&
    tasksToLaunchForPrimary === 0;

  return {
    tasksToLaunchForPrimary,
    taskIdsToStop,
    primaryCompleted,
    circuitBreakerTripped: false,
  };
}
