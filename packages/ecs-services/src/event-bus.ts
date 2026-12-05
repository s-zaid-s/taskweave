import type { DomainEvent, DomainEventListener, IEventBus } from '@taskweave/core';

export class SynchronousEventBus implements IEventBus {
  private readonly listeners = new Set<DomainEventListener>();

  publish(event: DomainEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  subscribe(listener: DomainEventListener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}
