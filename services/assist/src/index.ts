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

// A cache miss opens a new connection to Open-Meteo, which from ap-southeast-2 is four round trips
// of about 300 ms. The rest is room for slow DNS and one resent packet.
export const OPEN_METEO_TIMEOUT_MS = 3500;
export const CACHE_TIMEOUT_MS = 1000;

export const handler = createHandler(
  buildRoutes(
    {
      weather: openMeteoPort({ fetch: globalThis.fetch, timeoutMs: OPEN_METEO_TIMEOUT_MS }),
      cache: dynamoCachePort({
        // The timer in getWeather is the limit that holds a request. Two attempts only keep a call
        // that lost its race from retrying for long.
        client: new DynamoDBClient({ maxAttempts: 2 }),
        tableName: process.env.TABLE_NAME ?? '',
      }),
      cacheTimeoutMs: CACHE_TIMEOUT_MS,
    },
    defaultCell(process.env),
  ),
);
