# TaskWeave Architecture

TaskWeave uses **Hexagonal Architecture (Ports & Adapters)** across 9 backend TypeScript workspaces:

```
apps/ecs-api & apps/cluster-chaos
   └── @taskweave/client
          └── @taskweave/ecs-services
                 ├── @taskweave/placement-engine  ──► ports, core
                 ├── @taskweave/scheduler-engine  ──► ports, core
                 └── @taskweave/ports             ──► core
```
