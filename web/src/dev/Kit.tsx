import type { Job } from '@oddjobs/contracts';
import { useState, type ReactNode } from 'react';

import { Banner } from '../components/Banner';
import { ConfirmSheet } from '../components/BottomSheet';
import { Button, ButtonLink } from '../components/Button';
import { CodeDigits } from '../components/CodeDigits';
import { EmptyState } from '../components/EmptyState';
import { CheckIcon } from '../components/Icons';
import { JobCard } from '../components/JobCard';
import { Loading } from '../components/Loading';
import { Price } from '../components/Price';
import { ProposalLine } from '../components/ProposalLine';
import { TabBar } from '../components/TabBar';
import { TextField } from '../components/TextField';
import { TopBar } from '../components/TopBar';
import './kit.css';

const NOW = new Date('2026-12-20T12:00:00.000Z');

const sample: Job = {
  jobId: '01JFJ0B8ZX6Y4T9W3V2N1M0KQA',
  campus: 'open',
  kind: 'FETCH',
  title: 'Bring a litre of milk from the parlour',
  details: '',
  pickup: 'Campus parlour',
  dropArea: 'BH-3',
  listedPrice: 40,
  deadline: '2026-12-20T12:42:00.000Z',
  status: 'OPEN',
  posterId: 'kit-asha',
  posterName: 'Asha',
  version: 1,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
};

const samples: Job[] = [
  sample,
  { ...sample, jobId: '01JFJ0B8ZX6Y4T9W3V2N1M0KQB', kind: 'BORROW', title: 'Lend me a game controller for tonight', pickup: 'Your room', dropArea: 'GH-1', listedPrice: 0, deadline: '2026-12-20T15:20:00.000Z', posterName: 'Meera' },
  { ...sample, jobId: '01JFJ0B8ZX6Y4T9W3V2N1M0KQC', kind: 'OTHER', title: 'Share your notes for the signals quiz, the ones with the worked examples', pickup: 'Library, first floor', dropArea: 'BH-2', listedPrice: 120, deadline: '2026-12-20T12:09:00.000Z', posterName: 'Ravi' },
];

function Piece({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="rj-kit__piece" aria-label={name}>
      <h2 className="rj-kit__name">{name}</h2>
      {children}
    </section>
  );
}

/** `/dev/kit`: every shared piece on one page. It exists only under `npm run dev`. */
export function Component() {
  const [sheet, setSheet] = useState(false);
  const [name, setName] = useState('');

  return (
    <main className="rj-main rj-kit">
      <h1 className="rj-heading">The kit</h1>

      <Piece name="Top bar">
        <div className="rj-kit__frame">
          <TopBar />
          <TopBar title="Post a job" />
          <TopBar title="Job" back="/" />
        </div>
      </Piece>

      <Piece name="Button">
        <div className="rj-kit__row">
          <Button>Claim this job</Button>
          <Button kind="secondary">Offer a price</Button>
          <Button kind="quiet">Not now</Button>
        </div>
        <div className="rj-kit__row">
          <Button busy>Claiming</Button>
          <Button disabled>Claim this job</Button>
          <Button kind="danger">Cancel job</Button>
        </div>
        <div className="rj-patch rj-kit__stack">
          <Button block>Post this job</Button>
          <Button kind="secondary" block>
            Offer a price
          </Button>
          <Button kind="secondary" block disabled>
            Offer a price
          </Button>
          <ButtonLink kind="quiet" to="/">
            Back to the board
          </ButtonLink>
        </div>
      </Piece>

      <Piece name="Card">
        <ul className="rj-list">
          {samples.map((job) => (
            <li key={job.jobId}>
              <JobCard job={job} now={NOW} />
            </li>
          ))}
        </ul>
      </Piece>

      <Piece name="Text field">
        <div className="rj-patch rj-kit__stack">
          <TextField label="What do you need?" hint="3 to 80 letters" placeholder="Milk from the parlour" value={name} onChange={(event) => setName(event.target.value)} />
          <TextField label="What will you pay?" prefix="₹" inputMode="numeric" defaultValue="40" />
          <TextField label="Where from?" defaultValue="P" error="Say a little more: 2 letters or longer." />
          <TextField label="Anything else?" multiline placeholder="The blue packet, toned." />
        </div>
      </Piece>

      <Piece name="Bottom sheet">
        <Button kind="secondary" onClick={() => setSheet(true)}>
          Open the claim sheet
        </Button>
        <ConfirmSheet
          open={sheet}
          onClose={() => setSheet(false)}
          title="Claim this job for ₹40?"
          body="You bring a litre of milk from the campus parlour to BH-3. Asha pays you at the door."
          confirmLabel="Claim this job"
          onConfirm={() => setSheet(false)}
        />
      </Piece>

      <Piece name="Banner">
        <Banner onRetry={() => undefined}>Can't reach Rajai. Check your connection and try again.</Banner>
        <Banner>Someone else took this job.</Banner>
      </Piece>

      <Piece name="Empty state">
        <EmptyState title="The board is clear" action={<ButtonLink to="/post">Post a job</ButtonLink>}>
          Need something from the parlour? Post it and stay in your quilt.
        </EmptyState>
      </Piece>

      <Piece name="Loading state">
        <Loading label="Loading jobs" rows={2} />
      </Piece>

      <Piece name="Haggle thread">
        <ol className="rj-thread">
          <ProposalLine who="Ravi" mine={false} price={30} note="On my way back from class, 10 minutes." />
          <ProposalLine who="You" mine price={35} note="It is two packets, not one." />
          <ProposalLine who="Ravi" mine={false} price={35} />
        </ol>
      </Piece>

      <Piece name="Handoff code">
        <CodeDigits code="4821" />
      </Piece>

      <Piece name="Done">
        <div className="rj-done">
          <span className="rj-done__stamp">
            <CheckIcon size={36} />
          </span>
          <h2 className="rj-done__title">Done</h2>
          <Price amount={35} size="large" />
          <p className="rj-done__line">Pay Ravi in cash or by UPI. Thanks for keeping someone warm.</p>
        </div>
      </Piece>

      <Piece name="Tab bar">
        <div className="rj-kit__frame">
          <TabBar />
        </div>
      </Piece>
    </main>
  );
}
