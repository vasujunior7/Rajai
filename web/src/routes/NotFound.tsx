import { ButtonLink } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Screen } from '../components/Screen';

export function NotFound() {
  return (
    <Screen title="Not here">
      <EmptyState title="This page does not exist" action={<ButtonLink to="/">Go to the board</ButtonLink>}>
        The link may be old, or the job may be gone.
      </EmptyState>
    </Screen>
  );
}
