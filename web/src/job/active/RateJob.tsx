import type { Job, Thumb } from '@oddjobs/contracts';
import { useState } from 'react';

import { errorSentence } from '../../api/client';
import { useApi } from '../../app/context';
import { Banner } from '../../components/Banner';
import { screenLog } from './screenLog';
import { firstName } from './words';
import { useWords } from '../../lib/words';

/**
 * After a job: one thumb for the other person, once. The answer of the API is the truth, so a
 * thumb shows as given only after it went through. A double tap is answered 200 by the API.
 */
export function RateJob({ job, role }: { job: Job; role: 'poster' | 'runner' }) {
  const api = useApi();
  const w = useWords();
  const other = firstName(role === 'poster' ? job.runnerName : job.posterName);
  const [given, setGiven] = useState<Thumb | undefined>(role === 'poster' ? job.posterThumb : job.runnerThumb);
  const [sending, setSending] = useState<Thumb>();
  const [error, setError] = useState<string>();

  const send = async (thumb: Thumb) => {
    setSending(thumb);
    setError(undefined);
    const res = await api.rateJob(job.jobId, thumb);
    setSending(undefined);
    if (!res.ok) {
      setError(errorSentence(res.error));
      return;
    }
    screenLog({ event: 'job.rated', jobId: job.jobId, role });
    setGiven(role === 'poster' ? res.data.job.posterThumb : res.data.job.runnerThumb);
  };

  if (given !== undefined) {
    return (
      <p className="rj-rate rj-rate--given" role="status">
        {given === 'UP' ? `You gave ${other} a 👍. Thanks!` : `You gave ${other} a 👎. Thanks for saying.`}
      </p>
    );
  }

  return (
    <div className="rj-rate">
      <p className="rj-rate__ask" id={`rate-${job.jobId}`}>
        {w.rateAsk(other)}
      </p>
      <div className="rj-rate__thumbs" role="group" aria-labelledby={`rate-${job.jobId}`}>
        <button type="button" className="rj-rate__thumb" aria-label="Thumbs up" disabled={sending !== undefined} aria-busy={sending === 'UP' || undefined} onClick={() => void send('UP')}>
          👍
        </button>
        <button type="button" className="rj-rate__thumb" aria-label="Thumbs down" disabled={sending !== undefined} aria-busy={sending === 'DOWN' || undefined} onClick={() => void send('DOWN')}>
          👎
        </button>
      </div>
      {error !== undefined && <Banner>{error}</Banner>}
    </div>
  );
}
