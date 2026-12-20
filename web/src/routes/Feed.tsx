import { isExpired, type Point } from '@oddjobs/contracts';
import type { ComponentType } from 'react';

import { errorSentence } from '../api/client';
import { useViewer } from '../app/context';
import { Banner } from '../components/Banner';
import { Button, ButtonLink } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { JobCard } from '../components/JobCard';
import { Loading } from '../components/Loading';
import { Screen } from '../components/Screen';
import '../feed/feed.css';
import { useBoard } from '../feed/useBoard';
import { useNow } from '../feed/useNow';
import { PlaceAsk } from '../place/PlaceAsk';
import { usePlace } from '../place/usePlace';
import { weatherPlaceKey } from '../weather/readings';
import { WeatherStrip } from '../weather/WeatherStrip';
import { useWords } from '../lib/words';
import { TodayLine } from '../board/TodayLine';

export function BoardRoute() {
  return <Component Weather={WeatherStrip} Today={TodayLine} />;
}

/** `/`: the open jobs of the person's board, nearest first when they shared a place. */
export function Component({ Weather, Today }: { Weather?: ComponentType<{ place: Point | undefined }>; Today?: ComponentType } = {}) {
  const where = usePlace(useViewer().sub);
  const { state, stale, reload, more, loadingMore } = useBoard(where.place);
  // A job leaves the board at its deadline, also between two reads.
  const now = useNow(1000);
  const jobs = state.status === 'ready' ? state.data.jobs.filter((job) => !isExpired(job, now)) : [];
  const hasMore = state.status === 'ready' && state.data.nextCursor !== null;
  const w = useWords();

  return (
    <Screen wide>
      <div className="rj-board-head">
        <h1 className="rj-heading">
          {w.openJobs}
          {jobs.length > 0 && (
            <span className="rj-heading__count">
              {jobs.length}
              {hasMore && '+'} {w.onBoard}
            </span>
          )}
        </h1>
        <PlaceAsk where={where} />
        {Weather !== undefined && <Weather key={weatherPlaceKey(where.place)} place={where.place} />}
        {Today !== undefined && <Today />}
      </div>
      {state.status === 'loading' && <Loading label="Loading jobs" />}
      {state.status === 'error' && <Banner onRetry={reload}>{errorSentence(state.error)}</Banner>}
      {stale && (
        <p className="rj-board-stale" role="status">
          Couldn't refresh the board. Trying again in a few seconds.
        </p>
      )}
      {state.status === 'ready' && jobs.length === 0 && (
        <EmptyState title="The board is clear" action={<ButtonLink to="/post">Post a job</ButtonLink>}>
          Need something from the parlour? Post it and stay in your quilt.
        </EmptyState>
      )}
      {jobs.length > 0 && (
        <ul className="rj-list">
          {jobs.map((job) => (
            <li key={job.jobId}>
              <JobCard job={job} now={now} />
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <Button kind="secondary" block busy={loadingMore} onClick={more}>
          Show more jobs
        </Button>
      )}
    </Screen>
  );
}
