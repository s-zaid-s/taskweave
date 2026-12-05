import {
  DomainError, err, ok,
  type CapacityProviderWeight, type ClusterName, type ContainerInstance,
  type EcsCluster, type EcsService, type EcsTask, type InstanceId,
  type InstanceStatus, type Result, type ServiceDeployment,
  type ServiceEventRecord, type ServiceId, type TaskDefinition, type TaskId,
} from '@taskweave/core';
import type {
  CreateServiceInput, ITaskWeaveClient, RegisterInstanceInput,
  RegisterTaskDefInput, RunTaskInput, SchedulerTickReport, UpdateServiceInput,
} from '@taskweave/ports';

export interface HttpResponse<T = unknown> {
  readonly status: number;
  readonly body: T;
}

export interface HttpTransport {
  request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<HttpResponse<T>>;
}

interface ErrorEnvelope {
  readonly error?: { readonly code?: DomainError['code']; readonly message?: string };
}

function toResult<T>(res: HttpResponse<T | ErrorEnvelope>): Result<T> {
  if (res.status >= 200 && res.status < 300) return ok(res.body as T);
  const env = res.body as ErrorEnvelope;
  return err(new DomainError(env.error?.code ?? 'VALIDATION_ERROR', env.error?.message ?? 'TaskWeave API error.'));
}

export class TaskWeaveHttpClient implements ITaskWeaveClient {
  constructor(private readonly transport: HttpTransport) {}

  async createCluster(name: string, defaultCapacityProviders?: readonly CapacityProviderWeight[]): Promise<Result<EcsCluster>> {
    return toResult(await this.transport.request('POST', '/api/v1/clusters', { name, defaultCapacityProviders }));
  }

  async registerInstance(input: RegisterInstanceInput): Promise<Result<ContainerInstance>> {
    return toResult(await this.transport.request('POST', `/api/v1/clusters/${input.clusterName}/instances`, input));
  }

  async setInstanceStatus(instanceId: InstanceId, status: InstanceStatus): Promise<Result<ContainerInstance>> {
    return toResult(await this.transport.request('POST', `/api/v1/instances/${instanceId}/status`, { status }));
  }

  async listInstances(clusterName: ClusterName): Promise<readonly ContainerInstance[]> {
    const res = await this.transport.request<{ instances: readonly ContainerInstance[] }>('GET', `/api/v1/clusters/${clusterName}/instances`);
    return res.status === 200 ? res.body.instances : [];
  }

  async registerTaskDefinition(input: RegisterTaskDefInput): Promise<Result<TaskDefinition>> {
    return toResult(await this.transport.request('POST', '/api/v1/task-definitions', input));
  }

  async runTask(input: RunTaskInput): Promise<Result<EcsTask>> {
    return toResult(await this.transport.request('POST', `/api/v1/clusters/${input.clusterName}/tasks/run`, input));
  }

  async stopTask(taskId: TaskId, reason: string): Promise<Result<EcsTask>> {
    return toResult(await this.transport.request('POST', `/api/v1/tasks/${taskId}/stop`, { reason }));
  }

  async listTasks(clusterName: ClusterName): Promise<readonly EcsTask[]> {
    const res = await this.transport.request<{ tasks: readonly EcsTask[] }>('GET', `/api/v1/clusters/${clusterName}/tasks`);
    return res.status === 200 ? res.body.tasks : [];
  }

  async createService(input: CreateServiceInput): Promise<Result<EcsService>> {
    return toResult(await this.transport.request('POST', `/api/v1/clusters/${input.clusterName}/services`, input));
  }

  async updateService(input: UpdateServiceInput): Promise<Result<EcsService>> {
    return toResult(await this.transport.request('POST', `/api/v1/services/${input.serviceId}/update`, input));
  }

  async listDeployments(serviceId: ServiceId): Promise<readonly ServiceDeployment[]> {
    const res = await this.transport.request<{ deployments: readonly ServiceDeployment[] }>('GET', `/api/v1/services/${serviceId}/deployments`);
    return res.status === 200 ? res.body.deployments : [];
  }

  async listServiceEvents(serviceId: ServiceId): Promise<readonly ServiceEventRecord[]> {
    const res = await this.transport.request<{ events: readonly ServiceEventRecord[] }>('GET', `/api/v1/services/${serviceId}/events`);
    return res.status === 200 ? res.body.events : [];
  }

  async reconcileClusterTick(clusterName: ClusterName, deltaSeconds: number): Promise<Result<SchedulerTickReport>> {
    return toResult(await this.transport.request('POST', `/api/v1/clusters/${clusterName}/reconcile`, { deltaSeconds }));
  }
}
