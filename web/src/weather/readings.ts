import type { Point, WeatherResponse } from '@oddjobs/contracts';

import type { ApiResult, Client } from '../api/client';
import { log } from '../lib/log';

export const WEATHER_POLL_MS = 10 * 60_000;

export function weatherPlaceKey(place: Point | undefined) {
  return place === undefined ? 'default' : `${place.lat.toFixed(2)},${place.lon.toFixed(2)}`;
}

function createSource(api: Client, place: Point | undefined) {
  let lastRead = -Infinity;
  let lastAnswer: ApiResult<WeatherResponse> | undefined;
  let pending: Promise<ApiResult<WeatherResponse>> | undefined;
  const listeners = new Set<() => void>();

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    reading: () => lastAnswer?.ok ? lastAnswer.data : undefined,
    read(): Promise<ApiResult<WeatherResponse>> {
      if (pending !== undefined) return pending;
      const started = Date.now();
      if (lastAnswer !== undefined && started - lastRead < WEATHER_POLL_MS) return Promise.resolve(lastAnswer);

      lastRead = started;
      pending = api.getWeather(place).then((answer) => {
        lastAnswer = answer;
        pending = undefined;
        if (answer.ok) {
          log({ event: 'weather.read', outcome: answer.data.coldTip > 0 ? 'cold' : 'mild' });
        } else {
          const { error } = answer;
          log({
            event: 'weather.read',
            outcome: 'failed',
            ...(error.kind === 'api' ? { code: error.code, requestId: error.requestId } : {}),
          });
        }
        listeners.forEach((listener) => listener());
        return answer;
      });
      return pending;
    },
  };
}

const sources = new WeakMap<Client, Map<string, ReturnType<typeof createSource>>>();

export function weatherSource(api: Client, place: Point | undefined) {
  let byPlace = sources.get(api);
  if (byPlace === undefined) {
    byPlace = new Map();
    sources.set(api, byPlace);
  }
  const key = weatherPlaceKey(place);
  let source = byPlace.get(key);
  if (source === undefined) {
    source = createSource(api, place);
    byPlace.set(key, source);
  }
  return source;
}
