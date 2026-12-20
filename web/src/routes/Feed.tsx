import { useState } from 'react';

import { errorSentence } from '../api/client';
import { useLoad } from '../api/useLoad';
import { useApi } from '../app/context';
import { Banner } from '../components/Banner';
import { ButtonLink } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { JobCard } from '../components/JobCard';
import { Loading } from '../components/Loading';
import { Screen } from '../components/Screen';

/** `/`: the open jobs of the person's board. Task C2 fills in the refresh, the place and the expiry. */
export function Component() {
  const api = useApi();
  const { state, reload } = useLoad(() => api.listJobs(), [api]);
  const [now] = useState(() => new Date());

  return (
    <Screen>
      <h1 className="rj-heading">
        Open jobs
        {state.status === 'ready' && state.data.jobs.length > 0 && <span className="rj-heading__count">{state.data.jobs.length} on the board</span>}
      </h1>
      {state.status === 'loading' && <Loading label="Loading jobs" />}
      {state.status === 'error' && <Banner onRetry={reload}>{errorSentence(state.error)}</Banner>}
      {state.status === 'ready' && state.data.jobs.length === 0 && (
        <EmptyState title="The board is clear" action={<ButtonLink to="/post">Post a job</ButtonLink>}>
          Need something from the parlour? Post it and stay in your quilt.
        </EmptyState>
      )}
      {state.status === 'ready' && state.data.jobs.length > 0 && (
        <ul className="rj-list">
          {state.data.jobs.map((job) => (
            <li key={job.jobId}>
              <JobCard job={job} now={now} />
            </li>
          ))}
        </ul>
      )}
    </Screen>
  );
}
