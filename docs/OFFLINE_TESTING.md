# Offline Testing Guide

1. `OfflineNetworkGuard` blocks outbound `fetch` calls during every offline test and chaos simulation.
2. `InMemoryEcsStore` provides atomic multi-repository transactions with full snapshot rollback.
3. `ManualClock` drives task startup latencies, deregistration delays, instance drains, and circuit-breaker rollbacks deterministically.
4. `apps/ecs-api` runs in-process without opening network sockets.
