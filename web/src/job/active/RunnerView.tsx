import { ERRORS, nextActions } from '@oddjobs/contracts';
import { useId, useState } from 'react';

import { useApi, useViewer } from '../../app/context';
import { Banner } from '../../components/Banner';
import { ConfirmSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { rupees } from '../../lib/format';
import type { JobPanelProps } from '../panel';
import { CODE_LENGTH, CodePad } from './CodePad';
import { Headline, JobPatch } from './Summary';
import { triesLeftOf, useMove } from './useMove';
import { firstName, priceOf } from './words';

/** What the pad says under its boxes: nothing, a wrong code with the tries left, or a code that is locked. */
type PadState = { kind: 'open' } | { kind: 'wrong'; line: string } | { kind: 'locked'; line: string };

const tries = (left: number) => (left === 1 ? '1 try left.' : `${left} tries left.`);

/** What the runner sees while the job is theirs: the way and the door, the pickup, and the code pad. */
export function RunnerView(panel: JobPanelProps) {
  const { job } = panel;
  const api = useApi();
  const viewer = useViewer();
  const { busy, run } = useMove(panel);
  const moving = busy !== undefined;
  const [code, setCode] = useState('');
  const [pad, setPad] = useState<PadState>({ kind: 'open' });
  const [asking, setAsking] = useState(false);
  const padTitle = useId();

  const poster = firstName(job.posterName);
  const price = priceOf(job);
  const pickedUp = job.status === 'PICKED_UP';
  const locked = pad.kind === 'locked';
  const can = nextActions(job, undefined, viewer.sub, new Date());

  const handOver = async (digits: string) => {
    setPad({ kind: 'open' });
    const refused = await run('handoff', () => api.handoffJob(job.jobId, { code: digits }), ['BAD_CODE', 'CODE_LOCKED']);
    if (!refused) return;
    setCode('');
    const left = triesLeftOf(refused);
    if (refused.code === 'CODE_LOCKED') setPad({ kind: 'locked', line: refused.message });
    else if (left === 0) setPad({ kind: 'locked', line: ERRORS.CODE_LOCKED.message });
    else setPad({ kind: 'wrong', line: left === undefined ? refused.message : `${refused.message} ${tries(left)}` });
  };

  const type = (digits: string) => {
    setCode(digits);
    if (digits.length === CODE_LENGTH) void handOver(digits);
  };

  const giveBack = async () => {
    await run('release', () => api.releaseJob(job.jobId));
    setAsking(false);
  };

  const handoff = can.includes('handoff') && (
    <section className="rj-handoff" aria-labelledby={padTitle}>
      {pickedUp ? (
        <span className="rj-sr-only" id={padTitle}>
          The code
        </span>
      ) : (
        <h3 className="rj-handoff__title" id={padTitle}>
          Already at the door? Type {poster}'s code
        </h3>
      )}
      <CodePad value={code} onChange={type} disabled={moving} locked={locked} />
      {pad.kind !== 'open' && <Banner>{pad.line}</Banner>}
      {locked && (
        <p className="rj-active__hint">
          {can.includes('release')
            ? `You can give this job back, or ${poster} can cancel it.`
            : `This job can't be closed in the app any more. Hand it over and settle up with ${poster} in person.`}
        </p>
      )}
      {!locked && pickedUp && (
        <p className="rj-active__hint">
          Ask {poster} for the 4 digits when you hand over{job.dropExact ? ` at ${job.dropExact}` : ''}.
        </p>
      )}
      {!locked && (
        <Button kind={pickedUp ? 'primary' : 'secondary'} block busy={busy === 'handoff'} disabled={moving || code.length < CODE_LENGTH} onClick={() => void handOver(code)}>
          Hand over
        </Button>
      )}
    </section>
  );

  return (
    <div className="rj-active">
      <Headline job={job}>{locked ? 'The code is locked' : pickedUp ? `Type ${poster}'s code` : `Pick it up for ${poster}`}</Headline>

      {pickedUp && handoff}

      <JobPatch job={job}>{price === 0 ? `This one is a favour for ${poster}.` : `${poster} pays you ${rupees(price)} at the door, in cash or by UPI.`}</JobPatch>

      {can.includes('pickup') && !locked && (
        <Button block busy={busy === 'pickup'} disabled={moving} onClick={() => void run('pickup', () => api.pickupJob(job.jobId))}>
          I picked it up
        </Button>
      )}

      {!pickedUp && handoff}

      {can.includes('release') && (
        <>
          <Button kind="quiet" disabled={moving} onClick={() => setAsking(true)}>
            Give this job back
          </Button>
          <ConfirmSheet
            open={asking}
            onClose={() => setAsking(false)}
            title="Give this job back?"
            body={`It goes back on the board for someone else, and ${poster} will see that you gave it back.`}
            confirmLabel="Give this job back"
            cancelLabel="Keep it"
            confirmKind="danger"
            busy={busy === 'release'}
            confirmDisabled={moving}
            onConfirm={() => void giveBack()}
          />
        </>
      )}
    </div>
  );
}
