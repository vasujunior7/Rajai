import type { Routes } from './app';
import { claimRoutes } from './handlers/claim';
import { jobRoutes } from './handlers/jobs';
import type { Services } from './services';

export function createRoutes(s: Services): Routes {
  return { ...jobRoutes(s), ...claimRoutes(s) };
}
