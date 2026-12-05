import type { ClusterName, TaskFamily } from './primitives.js';
import type { CapacityProviderWeight, ContainerSpec, DeploymentConfiguration } from './entities.js';
import { DomainError, err, ok, type Result } from './result.js';

const ECS_NAME_REGEX = /^[a-zA-Z0-9_-]{1,255}$/;

export function parseClusterName(raw: string): Result<ClusterName> {
  const value = raw.trim();
  if (!ECS_NAME_REGEX.test(value)) {
    return err(new DomainError('VALIDATION_ERROR', `Invalid ECS cluster name "${raw}".`));
  }
  return ok(value as ClusterName);
}

export function parseTaskFamily(raw: string): Result<TaskFamily> {
  const value = raw.trim();
  if (!ECS_NAME_REGEX.test(value)) {
    return err(new DomainError('VALIDATION_ERROR', `Invalid task definition family "${raw}".`));
  }
  return ok(value as TaskFamily);
}

export function validateContainerSpecs(containers: readonly ContainerSpec[], taskCpu: number, taskMemory: number): Result<void> {
  if (containers.length === 0) {
    return err(new DomainError('VALIDATION_ERROR', 'TaskDefinition requires at least one container.'));
  }
  if (!Number.isInteger(taskCpu) || taskCpu < 128 || !Number.isInteger(taskMemory) || taskMemory < 128) {
    return err(new DomainError('VALIDATION_ERROR', 'Task CPU and memory must be integers >= 128.'));
  }
  const hasEssential = containers.some((c) => c.essential);
  if (!hasEssential) {
    return err(new DomainError('VALIDATION_ERROR', 'TaskDefinition must include at least one essential container.'));
  }
  const sumCpu = containers.reduce((acc, c) => acc + c.cpu, 0);
  const sumMem = containers.reduce((acc, c) => acc + c.memoryMiB, 0);
  if (sumCpu > taskCpu || sumMem > taskMemory) {
    return err(new DomainError('VALIDATION_ERROR', 'Container reservations cannot exceed task CPU/memory limits.'));
  }
  return ok(undefined);
}

export function validateDeploymentConfig(config: DeploymentConfiguration): Result<void> {
  if (config.minimumHealthyPercent < 0 || config.minimumHealthyPercent > 200) {
    return err(new DomainError('VALIDATION_ERROR', 'minimumHealthyPercent must lie in [0, 200].'));
  }
  if (config.maximumPercent < 100 || config.maximumPercent > 400) {
    return err(new DomainError('VALIDATION_ERROR', 'maximumPercent must lie in [100, 400].'));
  }
  if (config.minimumHealthyPercent > config.maximumPercent) {
    return err(new DomainError('VALIDATION_ERROR', 'minimumHealthyPercent cannot exceed maximumPercent.'));
  }
  return ok(undefined);
}

export function validateCapacityProviderStrategy(strategy: readonly CapacityProviderWeight[]): Result<void> {
  if (strategy.length === 0) return ok(undefined);
  let baseCount = 0;
  let totalWeight = 0;
  for (const item of strategy) {
    if (item.base < 0 || item.weight < 0) {
      return err(new DomainError('VALIDATION_ERROR', 'Capacity provider base and weight must be non-negative.'));
    }
    if (item.base > 0) baseCount += 1;
    totalWeight += item.weight;
  }
  if (baseCount > 1) {
    return err(new DomainError('VALIDATION_ERROR', 'At most one capacity provider in a strategy may specify base > 0.'));
  }
  if (totalWeight <= 0) {
    return err(new DomainError('VALIDATION_ERROR', 'Capacity provider strategy must have positive total weight.'));
  }
  return ok(undefined);
}
