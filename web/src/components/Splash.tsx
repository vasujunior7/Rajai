import { Wordmark } from './Wordmark';

/** The screen before the app knows who is signed in. */
export function Splash() {
  return (
    <div className="rj-app">
      <div className="rj-splash" role="status">
        <Wordmark size="large" />
        <span className="rj-sr-only">Opening Rajai</span>
      </div>
    </div>
  );
}
