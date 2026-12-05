# SOLID Principles in TaskWeave

- **SRP:** Task placement (`placement-engine`), rolling deployment scheduling (`scheduler-engine`), cluster/task/service control-plane operations, and storage are strictly separated.
- **OCP:** Custom placement strategies, capacity provider allocators, and storage adapters plug in cleanly via `@taskweave/ports`.
- **LSP:** `createOfflineTaskWeaveClient()` and `TaskWeaveHttpClient` implement the exact same `ITaskWeaveClient` interface.
- **ISP:** Persistence is segregated into 7 focused repositories (`clusters`, `instances`, `taskDefs`, `tasks`, `services`, `deployments`, `serviceEvents`).
- **DIP:** High-level services and API routes depend strictly on `@taskweave/ports` and `@taskweave/core`.
