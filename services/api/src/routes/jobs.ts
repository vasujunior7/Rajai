import type { Routes } from '../app';
import type { RouteDeps } from '../deps';

export type JobRoutes = Pick<Routes, 'postJob' | 'feed' | 'mine' | 'getJob'>;

export function jobRoutes(deps: RouteDeps): JobRoutes {
  return {};
}
