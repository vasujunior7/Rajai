import { EmptyState } from '../components/EmptyState';
import { Screen } from '../components/Screen';

/** `/mine`: the jobs the person posted and the ones they run. Task C4 replaces the body. */
export function Component() {
  return (
    <Screen title="My jobs">
      <EmptyState title="Your jobs will be here">The ones you posted, the ones you are running, and the code for the door.</EmptyState>
    </Screen>
  );
}
