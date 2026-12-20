import type { Routes } from '../app';
import type { RouteDeps } from '../deps';

export type OfferRoutes = Pick<Routes, 'makeOffer' | 'counter' | 'accept' | 'decline' | 'withdraw'>;

export function offerRoutes(deps: RouteDeps): OfferRoutes {
  return {};
}
