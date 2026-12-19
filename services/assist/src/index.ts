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

export const handler = createHandler(
  buildRoutes(
    {
      weather: openMeteoPort({ fetch: globalThis.fetch, timeoutMs: 2000 }),
      cache: dynamoCachePort({
        // The timer in getWeather is the limit that holds a request. Two attempts only keep a call
        // that lost its race from retrying for long.
        client: new DynamoDBClient({ maxAttempts: 2 }),
        tableName: process.env.TABLE_NAME ?? '',
      }),
      cacheTimeoutMs: 1000,
    },
    defaultCell(process.env),
  ),
);
