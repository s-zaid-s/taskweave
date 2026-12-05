import {
  DomainError, err, ok, validateCapacityProviderStrategy, validateDeploymentConfig,
  type ClusterName, type DeploymentId, type EcsService, type IEventBus,
  type Result, type ServiceDeployment, type ServiceId,
} from '@taskweave/core';
import type {
  CreateServiceInput, IClock, IIdGenerator, IUnitOfWork,
  SchedulerTickReport, UpdateServiceInput,
} from '@taskweave/ports';
import {
  advanceTaskLifecycle, DEFAULT_DEPLOYMENT_CONFIG, planRollingDeploymentStep,
} from '@taskweave/scheduler-engine';
import type { TaskExecutionService } from './task-service.js';

export class ServiceDeploymentService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly taskService: TaskExecutionService,
    private readonly clock: IClock,
    private readonly ids: IIdGenerator,
    private readonly events: IEventBus
  ) {}

  async createService(input: CreateServiceInput): Promise<Result<EcsService>> {
    if (input.desiredCount < 0) {
      return err(new DomainError('VALIDATION_ERROR', 'Service desiredCount cannot be negative.'));
    }
    const depConfig = input.deploymentConfig ?? DEFAULT_DEPLOYMENT_CONFIG;
    const depRes = validateDeploymentConfig(depConfig);
    if (!depRes.ok) return depRes;
    const capRes = validateCapacityProviderStrategy(input.capacityProviderStrategy ?? []);
    if (!capRes.ok) return capRes;

    return this.uow.runInTransaction(async (repos) => {
      if (!(await repos.clusters.findByName(input.clusterName))) {
        return err(new DomainError('NOT_FOUND', `Cluster "${input.clusterName}" not found.`));
      }
      if (!(await repos.taskDefs.findByArn(input.taskDefinitionArn))) {
        return err(new DomainError('NOT_FOUND', `TaskDefinition "${input.taskDefinitionArn}" not found.`));
      }
      if (await repos.services.findByName(input.clusterName, input.name.trim())) {
        return err(new DomainError('CONFLICT', `Service "${input.name}" already exists.`));
      }

      const now = this.clock.now();
      const serviceId = this.ids.nextId('svc') as ServiceId;
      const service: EcsService = {
        id: serviceId,
        clusterName: input.clusterName,
        name: input.name.trim(),
        desiredCount: input.desiredCount,
        taskDefinitionArn: input.taskDefinitionArn,
        launchType: input.launchType,
        capacityProviderStrategy: [...(input.capacityProviderStrategy ?? [])],
        placementStrategies: [...(input.placementStrategies ?? [])],
        placementConstraints: [...(input.placementConstraints ?? [])],
        deploymentConfig: depConfig,
        deregistrationDelaySeconds: input.deregistrationDelaySeconds ?? 15,
        createdAt: now,
        updatedAt: now,
      };

      const deployment: ServiceDeployment = {
        id: this.ids.nextId('dep') as DeploymentId,
        serviceId,
        taskDefinitionArn: input.taskDefinitionArn,
        status: 'PRIMARY',
        rolloutState: 'IN_PROGRESS',
        desiredCount: input.desiredCount,
        runningCount: 0,
        pendingCount: 0,
        failedTasks: 0,
        createdAt: now,
        updatedAt: now,
      };

      await repos.services.save(service);
      await repos.deployments.save(deployment);
      await repos.serviceEvents.append({
        serviceId,
        message: `Created service "${service.name}" with primary deployment ${deployment.id}.`,
        timestamp: now,
      });
      return ok(service);
    });
  }

  async updateService(input: UpdateServiceInput): Promise<Result<EcsService>> {
    return this.uow.runInTransaction(async (repos) => {
      const existing = await repos.services.findById(input.serviceId);
      if (!existing) return err(new DomainError('NOT_FOUND', `Service "${input.serviceId}" not found.`));

      const nextTaskDef = input.taskDefinitionArn ?? existing.taskDefinitionArn;
      if (!(await repos.taskDefs.findByArn(nextTaskDef))) {
        return err(new DomainError('NOT_FOUND', `TaskDefinition "${nextTaskDef}" not found.`));
      }
      const nextDesired = input.desiredCount ?? existing.desiredCount;
      if (nextDesired < 0) {
        return err(new DomainError('VALIDATION_ERROR', 'Service desiredCount cannot be negative.'));
      }

      const now = this.clock.now();
      const deployments = await repos.deployments.listByService(existing.id);

      if (nextTaskDef !== existing.taskDefinitionArn) {
        for (const dep of deployments) {
          if (dep.status === 'PRIMARY') {
            await repos.deployments.save({ ...dep, status: 'ACTIVE', updatedAt: now });
          }
        }
        const newDep: ServiceDeployment = {
          id: this.ids.nextId('dep') as DeploymentId,
          serviceId: existing.id,
          taskDefinitionArn: nextTaskDef,
          status: 'PRIMARY',
          rolloutState: 'IN_PROGRESS',
          desiredCount: nextDesired,
          runningCount: 0,
          pendingCount: 0,
          failedTasks: 0,
          createdAt: now,
          updatedAt: now,
        };
        await repos.deployments.save(newDep);
        await repos.serviceEvents.append({
          serviceId: existing.id,
          message: `Started rolling deployment ${newDep.id} for ${nextTaskDef}.`,
          timestamp: now,
        });
      } else {
        const primary = deployments.find((d) => d.status === 'PRIMARY');
        if (primary) {
          await repos.deployments.save({ ...primary, desiredCount: nextDesired, updatedAt: now });
        }
      }

      const updated: EcsService = {
        ...existing,
        taskDefinitionArn: nextTaskDef,
        desiredCount: nextDesired,
        updatedAt: now,
      };
      await repos.services.save(updated);
      return ok(updated);
    });
  }

  async reconcileClusterTick(clusterName: ClusterName, _deltaSeconds: number): Promise<Result<SchedulerTickReport>> {
    return this.uow.runInTransaction(async (repos) => {
      if (!(await repos.clusters.findByName(clusterName))) {
        return err(new DomainError('NOT_FOUND', `Cluster "${clusterName}" not found.`));
      }

      const now = this.clock.now();
      const services = await repos.services.listByCluster(clusterName);
      let tasksStarted = 0;
      let tasksStopped = 0;
      let rollbacksTriggered = 0;

      for (const service of services) {
        const deployments = await repos.deployments.listByService(service.id);
        const primary = deployments.find((d) => d.status === 'PRIMARY');
        if (!primary) continue;

        const currentTasks = await repos.tasks.listByService(service.id);
        let failedCountDelta = 0;

        for (const task of currentTasks) {
          if (task.lastStatus === 'STOPPED') continue;
          const prevStatus = task.lastStatus;
          const advanced = advanceTaskLifecycle(task, now, service.deregistrationDelaySeconds);
          await repos.tasks.save(advanced.task);

          if (advanced.task.lastStatus === 'STOPPED' && prevStatus !== 'STOPPED') {
            await this.taskService.releaseTaskResourcesInTx(repos, task);
            tasksStopped += 1;
            if (advanced.failedHealth && task.deploymentId === primary.id) {
              failedCountDelta += 1;
            }
          }
        }

        const updatedPrimary: ServiceDeployment = {
          ...primary,
          failedTasks: primary.failedTasks + failedCountDelta,
          updatedAt: now,
        };
        await repos.deployments.save(updatedPrimary);

        const refreshedTasks = await repos.tasks.listByService(service.id);
        const activeDeps = deployments.filter((d) => d.status === 'ACTIVE');
        const plan = planRollingDeploymentStep({
          service,
          primaryDeployment: updatedPrimary,
          activeDeployments: activeDeps,
          serviceTasks: refreshedTasks,
        });

        if (plan.circuitBreakerTripped) {
          await repos.deployments.save({
            ...updatedPrimary,
            status: 'INACTIVE',
            rolloutState: 'FAILED',
            updatedAt: now,
          });

          for (const task of refreshedTasks) {
            if (task.deploymentId === updatedPrimary.id && task.lastStatus !== 'STOPPED') {
              await repos.tasks.save({
                ...task,
                desiredStatus: 'STOPPED',
                stoppingAt: task.stoppingAt ?? now,
                stoppedReason: 'Deployment circuit breaker triggered rollback.',
              });
            }
          }

          if (service.deploymentConfig.circuitBreaker.rollback && service.lastCompletedTaskDefinitionArn) {
            const restoredArn = service.lastCompletedTaskDefinitionArn;
            const rollbackDep: ServiceDeployment = {
              id: this.ids.nextId('dep') as DeploymentId,
              serviceId: service.id,
              taskDefinitionArn: restoredArn,
              status: 'PRIMARY',
              rolloutState: 'IN_PROGRESS',
              desiredCount: service.desiredCount,
              runningCount: 0,
              pendingCount: 0,
              failedTasks: 0,
              createdAt: now,
              updatedAt: now,
            };
            await repos.deployments.save(rollbackDep);
            await repos.services.save({ ...service, taskDefinitionArn: restoredArn, updatedAt: now });
            await repos.serviceEvents.append({
              serviceId: service.id,
              message: `Circuit breaker rolled back deployment ${updatedPrimary.id} to ${restoredArn}.`,
              timestamp: now,
            });
            this.events.publish({
              type: 'CircuitBreakerRolledBack',
              serviceId: service.id,
              failedDeploymentId: updatedPrimary.id,
              restoredTaskDefArn: restoredArn,
              at: now,
            });
            rollbacksTriggered += 1;
          }
          continue;
        }

        for (const stopId of plan.taskIdsToStop) {
          const target = refreshedTasks.find((t) => t.id === stopId);
          if (target && target.desiredStatus !== 'STOPPED') {
            await repos.tasks.save({
              ...target,
              desiredStatus: 'STOPPED',
              stoppingAt: target.stoppingAt ?? now,
              stoppedReason: 'Replaced by primary rolling deployment.',
            });
          }
        }

        for (let i = 0; i < plan.tasksToLaunchForPrimary; i++) {
          const launched = await this.taskService.placeAndStartTaskInTx(repos, {
            clusterName,
            taskDefinitionArn: updatedPrimary.taskDefinitionArn,
            launchType: service.launchType,
            serviceId: service.id,
            deploymentId: updatedPrimary.id,
            strategies: service.placementStrategies,
            constraints: service.placementConstraints,
          });
          if (launched.ok) tasksStarted += 1;
        }

        const finalTasks = await repos.tasks.listByService(service.id);
        const primaryLive = finalTasks.filter((t) => t.deploymentId === updatedPrimary.id && t.lastStatus !== 'STOPPED');
        const runningCount = primaryLive.filter((t) => t.lastStatus === 'RUNNING').length;
        const pendingCount = primaryLive.filter((t) => t.lastStatus !== 'RUNNING').length;

        const completedNow = plan.primaryCompleted && updatedPrimary.rolloutState !== 'COMPLETED';
        await repos.deployments.save({
          ...updatedPrimary,
          runningCount,
          pendingCount,
          rolloutState: completedNow ? 'COMPLETED' : updatedPrimary.rolloutState,
          updatedAt: now,
        });

        if (completedNow) {
          for (const oldDep of activeDeps) {
            await repos.deployments.save({ ...oldDep, status: 'INACTIVE', updatedAt: now });
          }
          await repos.services.save({
            ...service,
            lastCompletedTaskDefinitionArn: updatedPrimary.taskDefinitionArn,
            updatedAt: now,
          });
          this.events.publish({
            type: 'DeploymentCompleted',
            serviceId: service.id,
            deploymentId: updatedPrimary.id,
            taskDefArn: updatedPrimary.taskDefinitionArn,
            at: now,
          });
        }
      }

      return ok({
        timestamp: now,
        servicesReconciled: services.length,
        tasksStarted,
        tasksStopped,
        rollbacksTriggered,
      });
    });
  }
}
