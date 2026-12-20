import type { Routes } from '../app';
import type { RouteDeps } from '../deps';

export type LifecycleRoutes = Pick<Routes, 'pickup' | 'handoff' | 'release' | 'cancel'>;

export function lifecycleRoutes(deps: RouteDeps): LifecycleRoutes {
  return {};
}
