import { createHandler, notImplemented, type Route } from './http';

// The real route table, keyed by `<METHOD> <path>`. D3a replaces the weather entry and D3b the parse entry.
export const routes: Record<string, Route> = {
  'POST /v1/assist/parse': notImplemented,
  'GET /v1/assist/weather': notImplemented,
};

export const handler = createHandler(routes);
