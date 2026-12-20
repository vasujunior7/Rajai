import { useState } from 'react';
import { useParams } from 'react-router';

import { errorSentence } from '../api/client';
import { useLoad } from '../api/useLoad';
import { useApi } from '../app/context';
import { Banner } from '../components/Banner';
import { Loading } from '../components/Loading';
import { Screen } from '../components/Screen';
import { ActiveJob } from '../job/ActiveJob';
import { OpenJob } from '../job/OpenJob';

const POLL_MS = 4000;

/**
 * `/jobs/:id`: reads one job every four seconds and hands it to the panel of
 * its status. A sentence that a panel says stays here, so the person who lost
 * a race still reads why when the job moves to the other panel.
 */
export function Component() {
  const { id = '' } = useParams();
  const api = useApi();
  const { state, reload, refresh } = useLoad(() => api.getJob(id), [api, id], { pollMs: POLL_MS });
  const [said, say] = useState<string>();

  return (
    <Screen title="Job" back="/">
      {state.status === 'loading' && <Loading label="Loading the job" />}
      {state.status === 'error' && <Banner onRetry={reload}>{errorSentence(state.error)}</Banner>}
      {state.status === 'ready' && (
        <>
          {said !== undefined && <Banner>{said}</Banner>}
          {state.data.job.status === 'OPEN' ? (
            <OpenJob job={state.data.job} offers={state.data.offers} records={state.data.records} refresh={refresh} say={say} />
          ) : (
            <ActiveJob job={state.data.job} offers={state.data.offers} records={state.data.records} refresh={refresh} say={say} />
          )}
        </>
      )}
    </Screen>
  );
}
