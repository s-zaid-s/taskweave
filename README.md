# TaskWeave — Offline-First Amazon ECS Control Plane, Placement & Deployment Engine

**TaskWeave** is a backend TypeScript monorepo implementing an Amazon Elastic Container Service (ECS) control plane, bin-packing and AZ-spread task placement engine, rolling deployment circuit breaker, and deterministic cluster chaos simulator—100% testable offline.

## Workspaces

- `@taskweave/core` — Domain models for `EcsCluster`, `ContainerInstance`, `TaskDefinition`, `EcsTask`, `EcsService`, `ServiceDeployment`, `CapacityProviderWeight`, and `DeploymentCircuitBreaker`.
- `@taskweave/ports` — Segregated repository, `IUnitOfWork`, `IPlacementEngine`, `IClock`, and `ITaskWeaveClient` interfaces.
- `@taskweave/placement-engine` — ECS `binpack`, `spread`, `distinctInstance`, and `memberOf` placement strategies, capacity provider `base + weight` allocation, and exact CPU/memory/port conservation verifier.
- `@taskweave/scheduler-engine` — Rolling deployment planner (`minimumHealthyPercent`, `maximumPercent`), task lifecycle state machine, and automatic circuit-breaker rollback.
- `@taskweave/storage-offline` — Transactional `InMemoryEcsStore`, `ManualClock`, and `OfflineNetworkGuard`.
- `@taskweave/ecs-services` — Application services (`ClusterService`, `TaskExecutionService`, `ServiceDeploymentService`).
- `@taskweave/client` — Dual-mode SDK (`createOfflineTaskWeaveClient` and `TaskWeaveHttpClient`).
- `apps/ecs-api` — In-process REST API router and Node HTTP server.
- `apps/cluster-chaos` — Seeded PRNG instance-drain and bad-image circuit-breaker chaos runner.
