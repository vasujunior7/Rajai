import type { Point } from '@oddjobs/contracts';

import { useLoad } from '../api/useLoad';
import { useApi } from '../app/context';
import { rupees } from '../lib/format';
import { WEATHER_POLL_MS, weatherSource } from './readings';
import './weather.css';

export function WeatherStrip({ place }: { place: Point | undefined }) {
  const source = weatherSource(useApi(), place);
  const { state, refreshError } = useLoad(source.read, [source], { pollMs: WEATHER_POLL_MS });
  const error = refreshError ?? (state.status === 'error' ? state.error : undefined);
  const unavailable = error?.kind === 'api' && error.status === 503 && error.code === 'UPSTREAM_DOWN';
  const reading = error === undefined && state.status === 'ready' ? state.data : undefined;

  return (
    <div className="rj-weather-slot">
      {(reading !== undefined || unavailable) && (
        <div className="rj-weather-strip">
          <p className="rj-weather-strip__line" role="status">
            {reading === undefined ? 'Weather is unavailable right now.' : (
              <>
                <strong>{Math.round(reading.tempC)} °C</strong>
                <span>{reading.condition}</span>
                {reading.coldTip > 0 && <span className="rj-weather-strip__cold">{rupees(reading.coldTip)} extra for runners</span>}
              </>
            )}
          </p>
          {reading !== undefined && (
            <a className="rj-weather-strip__source" href="https://open-meteo.com/">
              Weather data by Open-Meteo.com
            </a>
          )}
        </div>
      )}
    </div>
  );
}
