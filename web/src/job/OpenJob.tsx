import { isExpired, nextActions, type Offer } from '@oddjobs/contracts';
import { useEffect, useState } from 'react';

import { errorSentence, type ApiError } from '../api/client';
import { useApi, useViewer } from '../app/context';
import { ConfirmSheet } from '../components/BottomSheet';
import { Button, ButtonLink } from '../components/Button';
import { Haggle } from './open/Haggle';
import { JobFacts } from './open/JobFacts';
import { openLog } from './open/log';
import { PriceSheet } from './open/PriceSheet';
import { ShareJob } from './open/ShareJob';
import { isConflict, useMoves } from './open/useMoves';
import { acceptLabel, askedHint, claimBody, claimTitle, counterLabel, lastCounterLine, listedHint, offerLabel } from './open/words';
import type { JobPanelProps } from './panel';
import { useWords } from '../lib/words';
import './open/open.css';

type Sheet = { kind: 'claim' } | { kind: 'cancel' } | { kind: 'offer' } | { kind: 'counter'; runnerId: string };

/** The offers to show: what the page read, with any newer answer of a move this person just made. */
function latest(read: Offer[], written: Offer[]): Offer[] {
  const byRunner = new Map(read.map((offer) => [offer.runnerId, offer]));
  for (const offer of written) {
    const known = byRunner.get(offer.runnerId);
    if (known === undefined || offer.version > known.version) byRunner.set(offer.runnerId, offer);
  }
  return [...byRunner.values()];
}

/** For the poster: the offers that wait for an answer first, then the ones the runner must answer, then the closed ones. */
const turnRank = (offer: Offer) => {
  if (offer.status !== 'PENDING') return 2;
  return offer.lastProposedBy === 'RUNNER' ? 0 : 1;
};

/** An OPEN job: the job for everyone, then claim and haggle for a runner, or the offers for the poster. */
export function OpenJob({ job, offers, records, refresh, say }: JobPanelProps) {
  const api = useApi();
  const viewer = useViewer();
  const { working, begin, refuse, run } = useMoves({ job, refresh, say });
  const w = useWords();
  const [sheet, setSheet] = useState<Sheet>();
  const [sheetError, setSheetError] = useState<string>();
  const [written, setWritten] = useState<Offer[]>([]);

  const now = new Date();
  const expired = isExpired(job, now);
  const own = viewer.sub === job.posterId;
  const side = own ? 'POSTER' : 'RUNNER';
  const shown = latest(offers, written);
  const idle = working === undefined;

  useEffect(() => openLog({ event: 'job.shown', jobId: job.jobId, status: 'OPEN', role: own ? 'poster' : 'runner' }), [job.jobId, own]);

  const open = (next: Sheet) => {
    begin();
    setSheetError(undefined);
    setSheet(next);
  };
  const close = () => setSheet(undefined);
  const keep = (offer: Offer) => setWritten((before) => [...before.filter((other) => other.runnerId !== offer.runnerId), offer]);

  /** A price sheet stays open on a refusal the person can send again. A 409 closes it, because the offer under it is old. */
  const refuseInSheet = (error: ApiError) => {
    if (!isConflict(error)) return setSheetError(errorSentence(error));
    close();
    refuse(error);
  };

  async function claim() {
    const result = await run('claim', 'claim', () => api.claimJob(job.jobId), { leaves: true });
    close();
    if (!result.ok) refuse(result.error);
  }

  async function cancel() {
    const result = await run('cancel', 'cancel', () => api.cancelJob(job.jobId), { leaves: true });
    close();
    if (!result.ok) refuse(result.error);
  }

  async function offerPrice(price: number, note: string) {
    setSheetError(undefined);
    const result = await run('offer', 'offer', () => api.makeOffer(job.jobId, { price, note }));
    if (!result.ok) return refuseInSheet(result.error);
    keep(result.data.offer);
    close();
  }

  async function counter(offer: Offer, price: number, note: string) {
    setSheetError(undefined);
    const result = await run(`counter:${offer.runnerId}`, 'counter', () => api.counterOffer(job.jobId, offer.runnerId, { price, note, version: offer.version }));
    if (!result.ok) return refuseInSheet(result.error);
    keep(result.data.offer);
    close();
  }

  async function accept(offer: Offer) {
    begin();
    const result = await run(`accept:${offer.runnerId}`, 'accept', () => api.acceptOffer(job.jobId, offer.runnerId, { version: offer.version }), { leaves: true });
    if (!result.ok) refuse(result.error);
  }

  async function end(offer: Offer, move: 'decline' | 'withdraw') {
    begin();
    const send = move === 'decline' ? api.declineOffer : api.withdrawOffer;
    const result = await run(`${move}:${offer.runnerId}`, move, () => send(job.jobId, offer.runnerId));
    if (!result.ok) return refuse(result.error);
    keep(result.data.offer);
  }

  /** The buttons of one offer, as `nextActions` gives them for this person. */
  const answers = (offer: Offer) => {
    const can = nextActions(job, offer, viewer.sub, now);
    const out = own ? 'decline' : 'withdraw';
    if (!can.includes('accept') && !can.includes(out)) return null;
    return (
      <div className="rj-open__actions">
        {can.includes('accept') && (
          <Button block busy={working === `accept:${offer.runnerId}`} disabled={!idle} onClick={() => accept(offer)}>
            {acceptLabel(offer.price)}
          </Button>
        )}
        {can.includes('counter') && (
          <Button kind="secondary" block disabled={!idle} onClick={() => open({ kind: 'counter', runnerId: offer.runnerId })}>
            Counter
          </Button>
        )}
        {can.includes(out) && (
          <Button kind="quiet" busy={working === `${out}:${offer.runnerId}`} disabled={!idle} onClick={() => end(offer, out)}>
            {own ? 'Decline' : 'Withdraw my offer'}
          </Button>
        )}
      </div>
    );
  };

  const mine = own ? undefined : shown.find((offer) => offer.runnerId === viewer.sub);
  const can = nextActions(job, mine, viewer.sub, now);
  const haggling = mine !== undefined && mine.status === 'PENDING' && !expired;
  const countering = sheet?.kind === 'counter' ? shown.find((offer) => offer.runnerId === sheet.runnerId) : undefined;
  const otherName = (offer: Offer) => (own ? offer.runnerName : job.posterName);

  return (
    <>
      <JobFacts job={job} now={now} own={own} expired={expired} posterRecord={own ? undefined : (records?.[job.posterId] ?? 'none')} />

      {expired && (
        <div className="rj-open__note rj-open__note--ended">
          <p>This job ran out of time.</p>
          {!own && (
            <ButtonLink kind="secondary" to="/">
              Back to the board
            </ButtonLink>
          )}
        </div>
      )}

      {own && !expired && shown.length === 0 && (
        <p className="rj-open__note">No offers yet. Your job is on the board, and this page shows an offer as soon as one comes in.</p>
      )}
      {own &&
        [...shown]
          .sort((a, b) => turnRank(a) - turnRank(b) || b.updatedAt.localeCompare(a.updatedAt))
          .map((offer) => (
            <Haggle key={offer.runnerId} title={`${offer.runnerName}'s offer`} offer={offer} side="POSTER" other={offer.runnerName} live={!expired} record={records?.[offer.runnerId] ?? 'none'}>
              {answers(offer)}
            </Haggle>
          ))}
      {mine && (
        <Haggle title="Your offer" offer={mine} side="RUNNER" other={job.posterName} live={!expired}>
          {answers(mine)}
        </Haggle>
      )}

      {can.includes('claim') && (
        <div className="rj-open__actions">
          {mine && <p className="rj-open__aside">{haggling ? 'Or take it at the listed price.' : 'You can still take it at the listed price.'}</p>}
          <Button kind={haggling ? 'secondary' : 'primary'} block busy={working === 'claim'} disabled={!idle} onClick={() => open({ kind: 'claim' })}>
            {w.claim}
          </Button>
          {can.includes('offer') && (
            <Button kind="secondary" block disabled={!idle} onClick={() => open({ kind: 'offer' })}>
              {w.offer}
            </Button>
          )}
        </div>
      )}
      {can.includes('cancel') && (
        <div className="rj-open__actions rj-open__leave">
          <Button kind="quiet" busy={working === 'cancel'} disabled={!idle} onClick={() => open({ kind: 'cancel' })}>
            Cancel this job
          </Button>
        </div>
      )}

      {!expired && <ShareJob job={job} />}

      {!own && (
        <ConfirmSheet
          open={sheet?.kind === 'claim'}
          onClose={close}
          title={claimTitle(job)}
          body={claimBody(job)}
          confirmLabel="Claim this job"
          busy={working === 'claim'}
          onConfirm={claim}
        />
      )}
      {own && (
        <ConfirmSheet
          open={sheet?.kind === 'cancel'}
          onClose={close}
          title="Cancel this job?"
          body="It comes off the board, and every offer on it closes. You can't undo this."
          confirmLabel="Cancel this job"
          cancelLabel="Keep the job"
          confirmKind="danger"
          busy={working === 'cancel'}
          onConfirm={cancel}
        />
      )}
      {sheet?.kind === 'offer' && (
        <PriceSheet onClose={close} title="Offer a price" hint={listedHint(job)} sendLabel={offerLabel} busy={working === 'offer'} error={sheetError} onSend={offerPrice} />
      )}
      {countering && (
        <PriceSheet
          onClose={close}
          title="Counter with another price"
          lead={lastCounterLine(countering, side, otherName(countering))}
          hint={askedHint(countering, otherName(countering))}
          sendLabel={counterLabel}
          busy={working === `counter:${countering.runnerId}`}
          error={sheetError}
          onSend={(price, note) => counter(countering, price, note)}
        />
      )}
    </>
  );
}
