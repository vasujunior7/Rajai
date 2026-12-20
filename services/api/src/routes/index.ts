import type { Routes } from '../app';
import type { RouteDeps } from '../deps';
import { claimRoutes } from './claim';
import { jobRoutes } from './jobs';
import { lifecycleRoutes } from './lifecycle';
import { offerRoutes } from './offers';
import { rateRoutes } from './rate';

/** Every route of the service. Each group gives only its own keys, so no two groups can collide. */
export function buildRoutes(deps: RouteDeps): Routes {
  return { ...jobRoutes(deps), ...claimRoutes(deps), ...offerRoutes(deps), ...lifecycleRoutes(deps), ...rateRoutes(deps) };
}
