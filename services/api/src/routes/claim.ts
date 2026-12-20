import type { Routes } from '../app';
import type { RouteDeps } from '../deps';

export type ClaimRoutes = Pick<Routes, 'claim'>;

export function claimRoutes(deps: RouteDeps): ClaimRoutes {
  return {};
}
