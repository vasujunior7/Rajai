import { isExpired, type Job, type MineResponse, type Offer } from '@oddjobs/contracts';

import { firstName, priceOf } from '../job/active/words';
import { rupees, timeLeft } from '../lib/format';

/** One line of "My jobs": the job, where it stands in plain words, and whether it needs the person now. */
export interface Row {
  jobId: string;
  title: string;
  price: number;
  status: string;
  hint?: string;
  needsYou: boolean;
  /** `done` reads in leaf green, `over` in muted ink. */
  tone: 'live' | 'done' | 'over';
}

const base = (job: Job) => ({ jobId: job.jobId, title: job.title, price: priceOf(job), needsYou: false });
const done = (job: Job): Row => ({ ...base(job), status: 'Done', tone: 'done' });
const over = (job: Job, status: string): Row => ({ ...base(job), status, tone: 'over' });

const offersToAnswer = (n: number) => (n === 1 ? '1 offer to answer' : `${n} offers to answer`);

function postedRow(job: Job, now: Date, waiting: number): Row {
  const runner = firstName(job.runnerName);
  switch (job.status) {
    case 'OPEN':
      if (isExpired(job, now)) return over(job, 'Ran out of time');
      if (waiting > 0) return { ...base(job), status: offersToAnswer(waiting), hint: timeLeft(job.deadline, now).text, needsYou: true, tone: 'live' };
      return { ...base(job), status: 'On the board', hint: timeLeft(job.deadline, now).text, tone: 'live' };
    case 'ASSIGNED':
      return { ...base(job), status: `${runner} is coming`, hint: 'Have your code ready for the door', needsYou: true, tone: 'live' };
    case 'PICKED_UP':
      return { ...base(job), status: `${runner} picked it up`, hint: 'Give your code at the door', needsYou: true, tone: 'live' };
    case 'DONE':
      return done(job);
    case 'CANCELLED':
      return over(job, 'Cancelled');
  }
}

function runningRow(job: Job): Row {
  switch (job.status) {
    case 'OPEN':
      return { ...base(job), status: 'On the board', tone: 'live' };
    case 'ASSIGNED':
      return { ...base(job), status: 'Pick it up', hint: `From ${job.pickup}`, needsYou: true, tone: 'live' };
    case 'PICKED_UP':
      return { ...base(job), status: 'Picked up', hint: `Type ${firstName(job.posterName)}'s code at the door`, needsYou: true, tone: 'live' };
    case 'DONE':
      return done(job);
    case 'CANCELLED':
      return over(job, 'Cancelled');
  }
}

const asked = (price: number) => (price === 0 ? 'no money' : rupees(price));

function offeredRow({ job, offer }: { job: Job; offer: Offer }, now: Date): Row {
  const poster = firstName(job.posterName);
  const mine = { ...base(job), price: offer.price };
  if (offer.status === 'ACCEPTED' || job.runnerId === offer.runnerId) return runningRow(job);
  if (offer.status === 'DECLINED') return { ...mine, status: `${poster} said no`, tone: 'over' };
  if (offer.status === 'WITHDRAWN') return { ...mine, status: 'You took your offer back', tone: 'over' };
  if (job.status === 'CANCELLED') return { ...mine, status: 'Cancelled', tone: 'over' };
  if (job.status !== 'OPEN') return { ...mine, status: 'Someone else took it', tone: 'over' };
  if (isExpired(job, now)) return { ...mine, status: 'Ran out of time', tone: 'over' };
  if (offer.lastProposedBy === 'POSTER') return { ...mine, status: 'Your turn', hint: `${poster} asks for ${asked(offer.price)}`, needsYou: true, tone: 'live' };
  return { ...mine, status: `Waiting for ${poster}`, hint: `You asked for ${asked(offer.price)}`, tone: 'live' };
}

/** The rows that need the person come first, then the ones under way, then the ones that are over. Each keeps the order of the API. */
const rank = (row: Row) => (row.needsYou ? 0 : row.tone === 'live' ? 1 : 2);
const needsFirst = (rows: Row[]) => [...rows].sort((a, b) => rank(a) - rank(b));

export function rowsOf(mine: MineResponse, now: Date) {
  return {
    posted: needsFirst(mine.posted.map((job) => postedRow(job, now, mine.waiting?.[job.jobId] ?? 0))),
    running: needsFirst(mine.running.map(runningRow)),
    offered: needsFirst(mine.offered.map((pair) => offeredRow(pair, now))),
  };
}
