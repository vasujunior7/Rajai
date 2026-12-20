import type { Job } from '@oddjobs/contracts';

import type { PersonRecord } from '@oddjobs/contracts';

import { Price } from '../../components/Price';
import { Record } from '../../components/Record';
import { KIND_LABEL, kmAway, timeLeft } from '../../lib/format';

interface Props {
  job: Job;
  now: Date;
  /** The reader posted this job. */
  own: boolean;
  expired: boolean;
  /** For a runner: what others said of the poster. */
  posterRecord?: PersonRecord | 'none';
}

/** The job itself, the same for everyone who opens it. */
export function JobFacts({ job, now, own, expired, posterRecord }: Props) {
  const left = timeLeft(job.deadline, now);
  return (
    <article className="rj-patch rj-facts">
      <h2 className="rj-facts__title">{job.title}</h2>
      <div className="rj-facts__way">
        <ol className="rj-route">
          <li>
            <span className="rj-route__word">From</span> {job.pickup}
          </li>
          <li>
            <span className="rj-route__word">To</span> {job.dropArea}
          </li>
        </ol>
        <Price amount={job.listedPrice} size="large" />
      </div>
      <div className="rj-jobcard__foot rj-facts__foot">
        <span className="rj-jobcard__who">
          <span className="rj-kind">{KIND_LABEL[job.kind]}</span>
          <span>by {own ? 'you' : job.posterName}</span>
          {posterRecord !== undefined && <Record name={job.posterName} record={posterRecord === 'none' ? undefined : posterRecord} />}
          {job.distanceKm !== undefined && <span>{kmAway(job.distanceKm)}</span>}
        </span>
        <span className={expired || left.soon ? 'rj-timeleft rj-timeleft--soon' : 'rj-timeleft'}>{expired ? 'Ran out of time' : left.text}</span>
      </div>
      {job.details !== '' && <p className="rj-facts__details">{job.details}</p>}
    </article>
  );
}
