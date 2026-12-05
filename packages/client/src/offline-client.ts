import type { IsoTimestamp } from '@taskweave/core';
import type { IClock, IIdGenerator, IPlacementEngine, ITaskWeaveClient } from '@taskweave/ports';
import { EcsTaskPlacementEngine } from '@taskweave/placement-engine';
import { InMemoryEcsStore } from '@taskweave/storage-offline';
import {
  ClusterService, ServiceDeploymentService, SynchronousEventBus, TaskExecutionService,
} from '@taskweave/ecs-services';

export interface OfflineTaskWeaveDeps {
  readonly clock?: IClock;
  readonly ids?: IIdGenerator;
  readonly store?: InMemoryEcsStore;
  readonly placement?: IPlacementEngine;
}

export function createOfflineTaskWeaveClient(deps: OfflineTaskWeaveDeps = {}): ITaskWeaveClient {
  let seq = 0;
  const clock: IClock = deps.clock ?? { now: () => new Date().toISOString() as IsoTimestamp };
  const ids: IIdGenerator = deps.ids ?? { nextId: (prefix) => `${prefix}_${++seq}` };
  const store = deps.store ?? new InMemoryEcsStore();
  const placement = deps.placement ?? new EcsTaskPlacementEngine();
  const events = new SynchronousEventBus();

  const clusters = new ClusterService(store, clock, ids, events);
  const tasks = new TaskExecutionService(store, placement, clock, ids, events);
  const services = new ServiceDeploymentService(store, tasks, clock, ids, events);

  return {
    createCluster: (name, caps) => clusters.createCluster(name, caps),
    registerInstance: (input) => clusters.registerInstance(input),
    setInstanceStatus: (id, status) => clusters.setInstanceStatus(id, status),
    listInstances: (cluster) => store.repositories.instances.listByCluster(cluster),
    registerTaskDefinition: (input) => tasks.registerTaskDefinition(input),
    runTask: (input) => tasks.runTask(input),
    stopTask: (id, reason) => tasks.stopTask(id, reason),
    listTasks: (cluster) => store.repositories.tasks.listByCluster(cluster),
    createService: (input) => services.createService(input),
    updateService: (input) => services.updateService(input),
    listDeployments: (svcId) => store.repositories.deployments.listByService(svcId),
    listServiceEvents: (svcId) => store.repositories.serviceEvents.listByService(svcId),
    reconcileClusterTick: (cluster, dt) => services.reconcileClusterTick(cluster, dt),
  };
}
