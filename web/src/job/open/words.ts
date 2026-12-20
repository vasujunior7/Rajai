import { MAX_ROUND, type Job, type Offer, type Party } from '@oddjobs/contracts';

import { rupees } from '../../lib/format';

// Every sentence of the open job page that depends on a price, a name or a round.

export const acceptLabel = (price: number) => (price === 0 ? 'Accept for free' : `Accept ${rupees(price)}`);

export const offerLabel = (price: number | undefined) => {
  if (price === undefined) return 'Offer a price';
  return price === 0 ? 'Offer to do it free' : `Offer ${rupees(price)}`;
};

export const counterLabel = (price: number | undefined) => {
  if (price === undefined) return 'Counter';
  return price === 0 ? 'Counter with free' : `Counter with ${rupees(price)}`;
};

export const claimTitle = (job: Job) => (job.listedPrice === 0 ? 'Claim this job for free?' : `Claim this job for ${rupees(job.listedPrice)}?`);

export const claimBody = (job: Job) =>
  job.listedPrice === 0
    ? `It comes off the board and is yours to do. The drop is ${job.dropArea}. It is a favour, so no money changes hands.`
    : `It comes off the board and is yours to do. The drop is ${job.dropArea}, and ${job.posterName} pays you ${rupees(job.listedPrice)} at the door.`;

export const listedHint = (job: Job) =>
  job.listedPrice === 0 ? `Whole rupees. ${job.posterName} listed it as a favour.` : `Whole rupees. ${job.posterName} listed ${rupees(job.listedPrice)}.`;

export const askedHint = (offer: Offer, other: string) => `Whole rupees. ${other} asks for ${offer.price === 0 ? 'nothing' : rupees(offer.price)}.`;

export const roundLine = (round: number) => `Round ${round} of ${MAX_ROUND}`;

/** The way out of a haggle that is not an accept: the poster declines, the runner withdraws. */
const wayOut = (side: Party) => (side === 'POSTER' ? 'decline' : 'withdraw');
const otherSide = (side: Party): Party => (side === 'POSTER' ? 'RUNNER' : 'POSTER');

/** Said in the counter sheet when this counter would be the sixth and last proposal. */
export const lastCounterLine = (offer: Offer, side: Party, other: string) =>
  offer.round === MAX_ROUND - 1 ? `This is the last counter. After it, ${other} can only accept or ${wayOut(otherSide(side))}.` : undefined;

/**
 * Whose turn it is, or how the offer ended. `side` is the reader's side of
 * the haggle, `other` the first name of the person on the other side, and
 * `live` says that the job can still be taken.
 */
export function turnLine(offer: Offer, side: Party, other: string, live: boolean): string {
  if (offer.status === 'DECLINED') return side === 'POSTER' ? 'You declined this offer.' : `${other} declined this offer.`;
  if (offer.status === 'WITHDRAWN') return side === 'RUNNER' ? 'You withdrew this offer.' : `${other} withdrew this offer.`;
  if (offer.status === 'ACCEPTED') return 'This offer was accepted before the job came back to the board.';
  if (!live) return 'This offer closed when the job ran out of time.';

  const lastRound = offer.round >= MAX_ROUND;
  if (offer.lastProposedBy !== side) {
    return lastRound ? `Your turn. That was the last round, so you can only accept or ${wayOut(side)}.` : 'Your turn to answer.';
  }
  return lastRound
    ? `Waiting for ${other}. That was the last round, so ${other} can only accept or ${wayOut(otherSide(side))}.`
    : `Waiting for ${other} to answer.`;
}
