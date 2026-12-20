import { useId, useState } from 'react';

import { Button } from '../components/Button';
import './place.css';
import type { Place } from './usePlace';

/**
 * The one question about the person's place. It is a patch until they answer,
 * and after that one small line with a way to change the answer.
 */
export function PlaceAsk({ where }: { where: Place }) {
  const title = useId();
  const [reopened, setReopened] = useState(false);
  const looking = where.lookup === 'looking';
  const shared = where.answer === 'yes';

  if (where.answer !== 'unasked' && !reopened && !looking) {
    const failed = where.lookup === 'failed';
    return (
      <div className="rj-place-note" role={failed ? 'status' : undefined}>
        <p className="rj-place-note__text">
          {failed ? "Couldn't find your place, so the newest jobs come first." : shared ? 'Nearest jobs first, from your rough spot.' : 'Newest jobs first.'}
        </p>
        <Button kind="quiet" onClick={() => setReopened(true)}>
          {failed ? 'Try again' : 'Change'}
        </Button>
      </div>
    );
  }

  const answer = (act: () => void) => () => {
    setReopened(false);
    act();
  };
  return (
    <section className="rj-patch rj-place" aria-labelledby={title}>
      <h2 className="rj-place__title" id={title}>
        See the jobs nearest to you first
      </h2>
      <p className="rj-place__line">Rajai keeps a rough spot, about a kilometre wide, and never your exact place.</p>
      <div className="rj-place__choices">
        <Button busy={looking} onClick={answer(where.share)}>
          {looking ? 'Finding your place' : shared ? 'Update my place' : 'Use my place'}
        </Button>
        <Button kind="quiet" disabled={looking} onClick={answer(where.decline)}>
          {shared ? 'Stop using my place' : 'Not now'}
        </Button>
      </div>
    </section>
  );
}
