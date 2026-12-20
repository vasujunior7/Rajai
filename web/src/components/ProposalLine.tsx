import type { ReactNode } from 'react';

import { Price } from './Price';

interface Props {
  /** Who made it, as the reader sees it: "You" or a first name. */
  who: string;
  /** True when the reader made it. Their own lines sit on the right. */
  mine: boolean;
  price: number;
  note?: ReactNode;
}

/** One proposal of a haggle thread: who asked for what, and their note. */
export function ProposalLine({ who, mine, price, note }: Props) {
  return (
    <li className={mine ? 'rj-proposal rj-proposal--mine' : 'rj-proposal'}>
      <div className="rj-proposal__head">
        <span className="rj-proposal__who">{mine ? `${who} asked for` : `${who} asks for`}</span>
        <Price amount={price} />
      </div>
      {note && <p className="rj-proposal__note">{note}</p>}
    </li>
  );
}
