import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { createHandler, json, notImplemented, type Route } from './http';
import { dynamoCachePort, getWeather, openMeteoPort, type WeatherDeps } from './weather';

/** The real route table, keyed by `<METHOD> <path>`, with its ports passed in. D3b replaces the parse entry. */
export function buildRoutes(deps: WeatherDeps): Record<string, Route> {
  return {
    'POST /v1/assist/parse': notImplemented,
    'GET /v1/assist/weather': async (event, claims) =>
      json(200, await getWeather(deps, claims.campus, new Date(), event.requestContext.requestId)),
  };
}

// An unset or empty variable must not read as 0, which is a real latitude.
const coordinate = (value: string | undefined) => (value?.trim() ? Number(value) : Number.NaN);

export const handler = createHandler(
  buildRoutes({
    weather: openMeteoPort({
      fetch: globalThis.fetch,
      lat: coordinate(process.env.CAMPUS_LAT),
      lon: coordinate(process.env.CAMPUS_LON),
      timeoutMs: 2000,
    }),
    cache: dynamoCachePort({
      // The timer in getWeather is the limit that holds a request. Two attempts only keep a call
      // that lost its race from retrying for long.
      client: new DynamoDBClient({ maxAttempts: 2 }),
      tableName: process.env.TABLE_NAME ?? '',
    }),
    cacheTimeoutMs: 1000,
  }),
);
