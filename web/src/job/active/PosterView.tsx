import { nextActions } from '@oddjobs/contracts';
import { useId, useState } from 'react';

import { useWords } from '../../lib/words';

import { useApi, useViewer } from '../../app/context';
import { ConfirmSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { CodeDigits } from '../../components/CodeDigits';
import { rupees } from '../../lib/format';
import type { JobPanelProps } from '../panel';
import { Headline, JobPatch } from './Summary';
import { useMove } from './useMove';
import { firstName, priceOf } from './words';

/** What the poster sees while a runner has the job: who is coming, the price, and the code for the door. */
export function PosterView(panel: JobPanelProps) {
  const { job } = panel;
  const api = useApi();
  const viewer = useViewer();
  const { busy, run } = useMove(panel);
  const [asking, setAsking] = useState(false);
  const codeTitle = useId();
  const w = useWords();

  const runner = firstName(job.runnerName);
  const price = priceOf(job);
  const canCancel = nextActions(job, undefined, viewer.sub, new Date()).includes('cancel');

  const cancel = async () => {
    await run('cancel', () => api.cancelJob(job.jobId));
    setAsking(false);
  };

  return (
    <div className="rj-active">
      <Headline job={job}>{job.status === 'PICKED_UP' ? `${runner} picked it up` : `${runner} is coming`}</Headline>

      {job.handoffCode !== undefined && (
        <section className="rj-doorcode" aria-labelledby={codeTitle}>
          <h3 className="rj-doorcode__title" id={codeTitle}>
            {w.codeForDoor}
          </h3>
          <CodeDigits code={job.handoffCode} />
          <p className="rj-active__hint">Give this code at the door, only when you have your things.</p>
        </section>
      )}

      <JobPatch job={job}>{price === 0 ? `${runner} is doing this as a favour.` : `You pay ${runner} ${rupees(price)} at the door, in cash or by UPI.`}</JobPatch>

      {canCancel && (
        <>
          <Button kind="quiet" onClick={() => setAsking(true)}>
            Cancel this job
          </Button>
          <ConfirmSheet
            open={asking}
            onClose={() => setAsking(false)}
            title="Cancel this job?"
            body={`${runner} is already on it and will see that you cancelled. You can't take this back.`}
            confirmLabel="Cancel this job"
            cancelLabel="Keep it"
            confirmKind="danger"
            busy={busy === 'cancel'}
            onConfirm={() => void cancel()}
          />
        </>
      )}
    </div>
  );
}
