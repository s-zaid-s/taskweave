import type {
  CapacityProviderWeight, ClusterName, DomainError, InstanceId, InstanceStatus,
  Result, ServiceId, TaskId,
} from '@taskweave/core';
import type {
  CreateServiceInput, ITaskWeaveClient, RegisterInstanceInput,
  RegisterTaskDefInput, RunTaskInput, UpdateServiceInput,
} from '@taskweave/ports';

export interface ApiRequest {
  readonly method: string;
  readonly url: string;
  readonly body?: unknown;
}

export interface ApiResponse {
  readonly status: number;
  readonly body: unknown;
}

function errorToStatus(error: DomainError): number {
  switch (error.code) {
    case 'VALIDATION_ERROR': return 400;
    case 'NOT_FOUND': return 404;
    case 'CONFLICT':
    case 'INSTANCE_DRAINING': return 409;
    case 'INSUFFICIENT_CAPACITY':
    case 'DEPLOYMENT_FAILED': return 422;
    default: return 500;
  }
}

function send<T>(result: Result<T>, status = 200): ApiResponse {
  if (result.ok) return { status, body: result.value };
  return {
    status: errorToStatus(result.error),
    body: { error: { code: result.error.code, message: result.error.message } },
  };
}

export function createTaskWeaveRouter(client: ITaskWeaveClient) {
  return async function handle(req: ApiRequest): Promise<ApiResponse> {
    const parsed = new URL(req.url, 'http://localhost');
    const path = parsed.pathname;

    if (req.method === 'GET' && path === '/api/v1/health') {
      return { status: 200, body: { status: 'ok', service: 'taskweave-ecs-api' } };
    }

    if (req.method === 'POST' && path === '/api/v1/clusters') {
      const b = req.body as { name: string; defaultCapacityProviders?: readonly CapacityProviderWeight[] };
      return send(await client.createCluster(b.name, b.defaultCapacityProviders), 201);
    }

    const instMatch = path.match(/^\/api\/v1\/clusters\/([^/]+)\/instances$/);
    if (req.method === 'POST' && instMatch) {
      return send(await client.registerInstance(req.body as RegisterInstanceInput), 201);
    }
    if (req.method === 'GET' && instMatch) {
      return { status: 200, body: { instances: await client.listInstances(instMatch[1] as ClusterName) } };
    }

    const instStatusMatch = path.match(/^\/api\/v1\/instances\/([^/]+)\/status$/);
    if (req.method === 'POST' && instStatusMatch) {
      const b = req.body as { status: InstanceStatus };
      return send(await client.setInstanceStatus(instStatusMatch[1] as InstanceId, b.status));
    }

    if (req.method === 'POST' && path === '/api/v1/task-definitions') {
      return send(await client.registerTaskDefinition(req.body as RegisterTaskDefInput), 201);
    }

    const runTaskMatch = path.match(/^\/api\/v1\/clusters\/([^/]+)\/tasks\/run$/);
    if (req.method === 'POST' && runTaskMatch) {
      return send(await client.runTask(req.body as RunTaskInput), 201);
    }

    const stopTaskMatch = path.match(/^\/api\/v1\/tasks\/([^/]+)\/stop$/);
    if (req.method === 'POST' && stopTaskMatch) {
      const b = req.body as { reason: string };
      return send(await client.stopTask(stopTaskMatch[1] as TaskId, b.reason));
    }

    const listTasksMatch = path.match(/^\/api\/v1\/clusters\/([^/]+)\/tasks$/);
    if (req.method === 'GET' && listTasksMatch) {
      return { status: 200, body: { tasks: await client.listTasks(listTasksMatch[1] as ClusterName) } };
    }

    const svcMatch = path.match(/^\/api\/v1\/clusters\/([^/]+)\/services$/);
    if (req.method === 'POST' && svcMatch) {
      return send(await client.createService(req.body as CreateServiceInput), 201);
    }

    const updSvcMatch = path.match(/^\/api\/v1\/services\/([^/]+)\/update$/);
    if (req.method === 'POST' && updSvcMatch) {
      return send(await client.updateService(req.body as UpdateServiceInput));
    }

    const depMatch = path.match(/^\/api\/v1\/services\/([^/]+)\/deployments$/);
    if (req.method === 'GET' && depMatch) {
      return { status: 200, body: { deployments: await client.listDeployments(depMatch[1] as ServiceId) } };
    }

    const evMatch = path.match(/^\/api\/v1\/services\/([^/]+)\/events$/);
    if (req.method === 'GET' && evMatch) {
      return { status: 200, body: { events: await client.listServiceEvents(evMatch[1] as ServiceId) } };
    }

    const recMatch = path.match(/^\/api\/v1\/clusters\/([^/]+)\/reconcile$/);
    if (req.method === 'POST' && recMatch) {
      const b = req.body as { deltaSeconds: number };
      return send(await client.reconcileClusterTick(recMatch[1] as ClusterName, b.deltaSeconds));
    }

    return { status: 404, body: { error: { code: 'NOT_FOUND', message: 'Route not found.' } } };
  };
}
