import type {
  ClusterName, ContainerInstance, DeploymentId, EcsCluster, EcsService,
  EcsTask, InstanceId, ServiceDeployment, ServiceEventRecord, ServiceId,
  TaskDefArn, TaskDefinition, TaskFamily, TaskId,
} from '@taskweave/core';

export interface IClusterRepository {
  findByName(name: ClusterName): Promise<EcsCluster | null>;
  listAll(): Promise<readonly EcsCluster[]>;
  save(cluster: EcsCluster): Promise<void>;
}

export interface IContainerInstanceRepository {
  findById(id: InstanceId): Promise<ContainerInstance | null>;
  listByCluster(clusterName: ClusterName): Promise<readonly ContainerInstance[]>;
  save(instance: ContainerInstance): Promise<void>;
}

export interface ITaskDefinitionRepository {
  findByArn(arn: TaskDefArn): Promise<TaskDefinition | null>;
  listByFamily(family: TaskFamily): Promise<readonly TaskDefinition[]>;
  save(def: TaskDefinition): Promise<void>;
}

export interface ITaskRepository {
  findById(id: TaskId): Promise<EcsTask | null>;
  listByCluster(clusterName: ClusterName): Promise<readonly EcsTask[]>;
  listByService(serviceId: ServiceId): Promise<readonly EcsTask[]>;
  save(task: EcsTask): Promise<void>;
}

export interface IServiceRepository {
  findById(id: ServiceId): Promise<EcsService | null>;
  findByName(clusterName: ClusterName, name: string): Promise<EcsService | null>;
  listByCluster(clusterName: ClusterName): Promise<readonly EcsService[]>;
  listAll(): Promise<readonly EcsService[]>;
  save(service: EcsService): Promise<void>;
}

export interface IDeploymentRepository {
  findById(id: DeploymentId): Promise<ServiceDeployment | null>;
  listByService(serviceId: ServiceId): Promise<readonly ServiceDeployment[]>;
  save(deployment: ServiceDeployment): Promise<void>;
}

export interface IServiceEventRepository {
  append(record: ServiceEventRecord): Promise<void>;
  listByService(serviceId: ServiceId): Promise<readonly ServiceEventRecord[]>;
}

export interface IRepositoryRegistry {
  readonly clusters: IClusterRepository;
  readonly instances: IContainerInstanceRepository;
  readonly taskDefs: ITaskDefinitionRepository;
  readonly tasks: ITaskRepository;
  readonly services: IServiceRepository;
  readonly deployments: IDeploymentRepository;
  readonly serviceEvents: IServiceEventRepository;
}

export interface IUnitOfWork {
  runInTransaction<T>(work: (repos: IRepositoryRegistry) => Promise<T>): Promise<T>;
}
