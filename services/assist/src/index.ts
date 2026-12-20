import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { createHandler, json, notImplemented, type Route } from './http';
import { defaultCell, dynamoCachePort, getWeather, openMeteoPort, placeFor, type Cell, type WeatherDeps } from './weather';

/**
 * The real route table, keyed by `<METHOD> <path>`, with its ports passed in. D3b replaces the parse entry.
 * `fallback` is the stack's default place, for a caller who sends none. A stack may have none.
 */
export function buildRoutes(deps: WeatherDeps, fallback?: Cell): Record<string, Route> {
  return {
    'POST /v1/assist/parse': notImplemented,
    'GET /v1/assist/weather': async (event) => {
      // Refuses a bad place with 400 before any port is called.
      const { cell, place } = placeFor(event.queryStringParameters, fallback);
      return json(200, await getWeather(deps, cell, new Date(), { place, requestId: event.requestContext.requestId }));
    },
  };
}

// On the dev stage no call to Open-Meteo reached 2 s in 13 timed misses, and two of those misses
// took 2.1 s in all. 3.5 s leaves room over that. `upstreamMs` in the log shows what a call used.
const OPEN_METEO_TIMEOUT_MS = 3500;
const CACHE_TIMEOUT_MS = 1000;

/** The ports of the deployed handler, with its limits. A test passes a `fetch` and a client of its own. */
export function realDeps(ports: { fetch: typeof fetch; client: Pick<DynamoDBClient, 'send'>; tableName: string }): WeatherDeps {
  return {
    weather: openMeteoPort({ fetch: ports.fetch, timeoutMs: OPEN_METEO_TIMEOUT_MS }),
    cache: dynamoCachePort({ client: ports.client, tableName: ports.tableName }),
    cacheTimeoutMs: CACHE_TIMEOUT_MS,
  };
}

export const handler = createHandler(
  buildRoutes(
    realDeps({
      fetch: globalThis.fetch,
      // The timer in getWeather is the limit that holds a request. Two attempts only keep a call
      // that lost its race from retrying for long.
      client: new DynamoDBClient({ maxAttempts: 2 }),
      tableName: process.env.TABLE_NAME ?? '',
    }),
    defaultCell(process.env),
  ),
);
