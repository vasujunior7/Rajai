import { EmptyState } from '../components/EmptyState';
import { Screen } from '../components/Screen';

/** `/jobs/:id`: one job, with claim and haggle. Task C3 replaces the body and reads `useParams().id`. */
export function Component() {
  return (
    <Screen title="Job" back="/">
      <EmptyState title="This page is on its way">You will claim this job here, or offer another price.</EmptyState>
    </Screen>
  );
}
