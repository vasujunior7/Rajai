import { errorSentence } from '../api/client';
import { useLoad } from '../api/useLoad';
import { useApi } from '../app/context';
import { Banner } from '../components/Banner';
import { Loading } from '../components/Loading';
import { Screen } from '../components/Screen';
import { Groups } from '../mine/Groups';

const POLL_MS = 4000;

/** `/mine`: the jobs the person posted, the ones they run and their offers, read again every four seconds. */
export function Component() {
  const api = useApi();
  const { state, reload } = useLoad(() => api.listMine(), [api], { pollMs: POLL_MS });

  return (
    <Screen wide title="My jobs">
      {state.status === 'loading' && <Loading label="Loading your jobs" />}
      {state.status === 'error' && <Banner onRetry={reload}>{errorSentence(state.error)}</Banner>}
      {state.status === 'ready' && <Groups mine={state.data} />}
    </Screen>
  );
}
