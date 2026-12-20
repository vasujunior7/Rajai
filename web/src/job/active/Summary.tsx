import type { Job, JobStatus } from '@oddjobs/contracts';
import type { ReactNode } from 'react';

import { Price } from '../../components/Price';
import { priceOf } from './words';

const STEPS: readonly (readonly [JobStatus, string])[] = [
  ['ASSIGNED', 'Assigned'],
  ['PICKED_UP', 'Picked up'],
  ['DONE', 'Done'],
];

/** The three steps of a job that has a runner, with the one it stands on marked. */
function Steps({ status }: { status: JobStatus }) {
  const now = STEPS.findIndex(([step]) => step === status);
  return (
    <ol className="rj-steps" aria-label="Where this job stands">
      {STEPS.map(([step, word], place) => (
        <li key={step} className={place <= now ? 'rj-steps__step rj-steps__step--reached' : 'rj-steps__step'} aria-current={place === now ? 'step' : undefined}>
          {word}
        </li>
      ))}
    </ol>
  );
}

/** The top of the panel: what is happening in one line, the agreed price, and where the job stands. */
export function Headline({ job, children }: { job: Job; children: ReactNode }) {
  return (
    <div className="rj-active__head">
      <div className="rj-active__headline">
        <h2 className="rj-active__title">{children}</h2>
        <p>
          <span className="rj-sr-only">Agreed price </span>
          <Price amount={priceOf(job)} />
        </p>
      </div>
      <Steps status={job.status} />
    </div>
  );
}

/** The job on a patch: what it is and the way. The exact door shows only when the job carries it. */
export function JobPatch({ job, children }: { job: Job; children?: ReactNode }) {
  return (
    <section className="rj-patch" aria-label="The job">
      <h3 className="rj-jobcard__title">{job.title}</h3>
      {job.details && <p className="rj-active__details">{job.details}</p>}
      <ol className="rj-route">
        <li>
          <span className="rj-route__word">From</span> {job.pickup}
        </li>
        <li>
          <span className="rj-route__word">To</span> {job.dropArea}
          {job.dropExact && (
            <span className="rj-active__door">
              <span className="rj-route__word">Door</span> {job.dropExact}
            </span>
          )}
        </li>
      </ol>
      {children && <p className="rj-active__pay">{children}</p>}
    </section>
  );
}
