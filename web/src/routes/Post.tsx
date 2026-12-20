import { EmptyState } from '../components/EmptyState';
import { Screen } from '../components/Screen';

/** `/post`: the form that posts a job. Task C2 replaces the body. */
export function Component() {
  return (
    <Screen title="Post a job">
      <EmptyState title="The form is on its way">You will say what you need, where it is, and what you will pay.</EmptyState>
    </Screen>
  );
}
