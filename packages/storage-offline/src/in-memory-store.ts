import type {
  ClusterName, ContainerInstance, DeploymentId, EcsCluster, EcsService,
  EcsTask, InstanceId, ServiceDeployment, ServiceEventRecord, ServiceId,
  TaskDefArn, TaskDefinition, TaskId,
} from '@taskweave/core';
import type { IRepositoryRegistry, IUnitOfWork } from '@taskweave/ports';

export class InMemoryEcsStore implements IUnitOfWork {
  private clustersMap = new Map<ClusterName, EcsCluster>();
  private instancesMap = new Map<InstanceId, ContainerInstance>();
  private taskDefsMap = new Map<TaskDefArn, TaskDefinition>();
  private tasksMap = new Map<TaskId, EcsTask>();
  private servicesMap = new Map<ServiceId, EcsService>();
  private deploymentsMap = new Map<DeploymentId, ServiceDeployment>();
  private serviceEventsList: ServiceEventRecord[] = [];

  readonly repositories: IRepositoryRegistry = {
    clusters: {
      findByName: async (name) => this.clustersMap.get(name) ?? null,
      listAll: async () => [...this.clustersMap.values()],
      save: async (c) => { this.clustersMap.set(c.name, c); },
    },
    instances: {
      findById: async (id) => this.instancesMap.get(id) ?? null,
      listByCluster: async (clusterName) =>
        [...this.instancesMap.values()].filter((i) => i.clusterName === clusterName),
      save: async (inst) => { this.instancesMap.set(inst.id, inst); },
    },
    taskDefs: {
      findByArn: async (arn) => this.taskDefsMap.get(arn) ?? null,
      listByFamily: async (family) =>
        [...this.taskDefsMap.values()]
          .filter((d) => d.family === family)
          .sort((a, b) => a.revision - b.revision),
      save: async (def) => { this.taskDefsMap.set(def.arn, def); },
    },
    tasks: {
      findById: async (id) => this.tasksMap.get(id) ?? null,
      listByCluster: async (clusterName) =>
        [...this.tasksMap.values()].filter((t) => t.clusterName === clusterName),
      listByService: async (serviceId) =>
        [...this.tasksMap.values()].filter((t) => t.serviceId === serviceId),
      save: async (task) => { this.tasksMap.set(task.id, task); },
    },
    services: {
      findById: async (id) => this.servicesMap.get(id) ?? null,
      findByName: async (clusterName, name) =>
        [...this.servicesMap.values()].find((s) => s.clusterName === clusterName && s.name === name) ?? null,
      listByCluster: async (clusterName) =>
        [...this.servicesMap.values()].filter((s) => s.clusterName === clusterName),
      listAll: async () => [...this.servicesMap.values()],
      save: async (svc) => { this.servicesMap.set(svc.id, svc); },
    },
    deployments: {
      findById: async (id) => this.deploymentsMap.get(id) ?? null,
      listByService: async (serviceId) =>
        [...this.deploymentsMap.values()].filter((d) => d.serviceId === serviceId),
      save: async (dep) => { this.deploymentsMap.set(dep.id, dep); },
    },
    serviceEvents: {
      append: async (record) => { this.serviceEventsList.push(record); },
      listByService: async (serviceId) =>
        this.serviceEventsList.filter((e) => e.serviceId === serviceId),
    },
  };

  async runInTransaction<T>(work: (repos: IRepositoryRegistry) => Promise<T>): Promise<T> {
    const snapClusters = new Map(this.clustersMap);
    const snapInstances = new Map(this.instancesMap);
    const snapTaskDefs = new Map(this.taskDefsMap);
    const snapTasks = new Map(this.tasksMap);
    const snapServices = new Map(this.servicesMap);
    const snapDeployments = new Map(this.deploymentsMap);
    const snapEvents = [...this.serviceEventsList];

    try {
      return await work(this.repositories);
    } catch (error) {
      this.clustersMap = snapClusters;
      this.instancesMap = snapInstances;
      this.taskDefsMap = snapTaskDefs;
      this.tasksMap = snapTasks;
      this.servicesMap = snapServices;
      this.deploymentsMap = snapDeployments;
      this.serviceEventsList = snapEvents;
      throw error;
    }
  }
}
