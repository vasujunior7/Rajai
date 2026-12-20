import { MAX_ROUND, type Offer, type Party } from '@oddjobs/contracts';
import type { ReactNode } from 'react';

import { ProposalLine } from '../../components/ProposalLine';
import { Record } from '../../components/Record';
import type { PersonRecord } from '@oddjobs/contracts';
import { roundLine, turnLine } from './words';

interface Props {
  /** Whose offer it is, as the reader says it: "Your offer" or "Meera's offer". */
  title: string;
  offer: Offer;
  /** The reader's side of the haggle. */
  side: Party;
  /** The first name of the person on the other side. */
  other: string;
  /** The job can still be taken. */
  live: boolean;
  /** The buttons of this offer. */
  children?: ReactNode;
  /** For the poster: what others said of this runner. Absent when it is the reader's own offer. */
  record?: PersonRecord | 'none';
}

/** One knot for each of the six rounds. A tied knot is a round that was played. */
function Rounds({ round }: { round: number }) {
  return (
    <p className="rj-rounds">
      <span className="rj-rounds__knots" aria-hidden="true">
        {Array.from({ length: MAX_ROUND }, (_, at) => (
          <span key={at} className={at < round ? 'rj-rounds__knot rj-rounds__knot--tied' : 'rj-rounds__knot'} />
        ))}
      </span>
      {roundLine(round)}
    </p>
  );
}

/** One offer as a thread: every proposal, the round, whose turn it is or how it ended, and its buttons. */
export function Haggle({ title, offer, side, other, live, children, record }: Props) {
  const closed = offer.status !== 'PENDING' || !live;
  return (
    <section className="rj-haggle" aria-label={title}>
      <div className="rj-haggle__head">
        <h2 className="rj-haggle__title">
          {title}
          {record !== undefined && <Record name={other} record={record === 'none' ? undefined : record} />}
        </h2>
        <Rounds round={offer.round} />
      </div>
      <ol className="rj-thread">
        {offer.history.map((proposal, at) => {
          const mine = proposal.by === side;
          return <ProposalLine key={at} who={mine ? 'You' : other} mine={mine} price={proposal.price} note={proposal.note === '' ? undefined : proposal.note} />;
        })}
      </ol>
      <p className={closed ? 'rj-haggle__turn rj-haggle__turn--closed' : 'rj-haggle__turn'} aria-live="polite">
        {turnLine(offer, side, other, live)}
      </p>
      {children}
    </section>
  );
}
