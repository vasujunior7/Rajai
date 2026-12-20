import type { MineResponse } from '@oddjobs/contracts';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';

import { ButtonLink } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Price } from '../components/Price';
import { screenLog, type MineTab } from '../job/active/screenLog';
import './mine.css';
import { rowsOf, type Row } from './rows';

const TABS: readonly { id: MineTab; label: string }[] = [
  { id: 'posted', label: 'Posted' },
  { id: 'running', label: 'Running' },
  { id: 'offered', label: 'Offers' },
];

const EMPTY: Readonly<Record<MineTab, { title: string; line: string; to: string; action: string }>> = {
  posted: { title: 'Nothing posted yet', line: 'Need something brought to your door? Post it and stay in your quilt.', to: '/post', action: 'Post a job' },
  running: { title: 'You are not running a job', line: 'Pick one from the board on your way, and earn a little.', to: '/', action: 'See the board' },
  offered: { title: 'No offers yet', line: 'Like a job but not its price? Open it and offer yours.', to: '/', action: 'See the board' },
};

function RowLink({ row }: { row: Row }) {
  return (
    <Link to={`/jobs/${encodeURIComponent(row.jobId)}`} className="rj-patch rj-minerow">
      <div className="rj-jobcard__head">
        <h3 className="rj-jobcard__title">{row.title}</h3>
        <Price amount={row.price} />
      </div>
      <div className="rj-minerow__foot">
        <span className={`rj-minerow__status rj-minerow__status--${row.tone}`}>{row.status}</span>
        {row.needsYou && <span className="rj-minerow__needs">Needs you</span>}
      </div>
      {row.hint && <p className="rj-minerow__hint">{row.hint}</p>}
    </Link>
  );
}

/** The three groups of "My jobs" behind tabs. It opens on the first group that needs the person. */
export function Groups({ mine }: { mine: MineResponse }) {
  const rows = rowsOf(mine, new Date());
  const [tab, setTab] = useState<MineTab>(
    () => (TABS.find(({ id }) => rows[id].some((row) => row.needsYou)) ?? TABS.find(({ id }) => rows[id].length > 0) ?? TABS[0]!).id,
  );
  const buttons = useRef<Partial<Record<MineTab, HTMLButtonElement | null>>>({});
  const name = useId();

  const counts = { posted: rows.posted.length, running: rows.running.length, offered: rows.offered.length };
  const needsYou = rows[tab].filter((row) => row.needsYou).length;
  useEffect(() => {
    screenLog({ event: 'mine.shown', tab, ...counts, needsYou });
  }, [tab, counts.posted, counts.running, counts.offered, needsYou]);

  const step = (by: number) => {
    const next = TABS[(TABS.findIndex(({ id }) => id === tab) + by + TABS.length) % TABS.length]!.id;
    setTab(next);
    buttons.current[next]?.focus();
  };
  const empty = EMPTY[tab];

  return (
    <>
      <div className="rj-tabs" role="tablist" aria-label="My jobs">
        {TABS.map(({ id, label }) => {
          const needs = rows[id].some((row) => row.needsYou);
          return (
            <button
              key={id}
              ref={(button) => {
                buttons.current[id] = button;
              }}
              type="button"
              role="tab"
              id={`${name}-${id}`}
              className={needs ? 'rj-tabs__tab rj-tabs__tab--needs' : 'rj-tabs__tab'}
              aria-selected={tab === id}
              aria-controls={`${name}-panel`}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight') step(1);
                if (event.key === 'ArrowLeft') step(-1);
              }}
            >
              {label} <span className="rj-tabs__count">{counts[id]}</span>
              {needs && <span className="rj-sr-only">, needs you</span>}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${name}-panel`} aria-labelledby={`${name}-${tab}`}>
        {rows[tab].length === 0 ? (
          <EmptyState title={empty.title} action={<ButtonLink to={empty.to}>{empty.action}</ButtonLink>}>
            {empty.line}
          </EmptyState>
        ) : (
          <ul className="rj-list">
            {rows[tab].map((row) => (
              <li key={row.jobId}>
                <RowLink row={row} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
