import { Buti } from './Icons';

/** The name of the app, with the buti beside it. */
export function Wordmark({ size = 'bar' }: { size?: 'bar' | 'large' }) {
  return (
    <span className={size === 'large' ? 'rj-wordmark rj-wordmark--large' : 'rj-wordmark'}>
      <Buti />
      rajai
    </span>
  );
}
