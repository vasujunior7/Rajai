import type { Job } from '@oddjobs/contracts';
import { Link } from 'react-router';

import { KIND_LABEL, kmAway, timeLeft } from '../lib/format';
import { Price } from './Price';

/** One open job on the board. The whole card opens the job page. */
export function JobCard({ job, now }: { job: Job; now: Date }) {
  const left = timeLeft(job.deadline, now);
  return (
    <Link to={`/jobs/${encodeURIComponent(job.jobId)}`} className="rj-patch rj-jobcard">
      <div className="rj-jobcard__head">
        <h3 className="rj-jobcard__title">{job.title}</h3>
        <Price amount={job.listedPrice} />
      </div>
      <ol className="rj-route">
        <li>
          <span className="rj-route__word">From</span> {job.pickup}
        </li>
        <li>
          <span className="rj-route__word">To</span> {job.dropArea}
        </li>
      </ol>
      <div className="rj-jobcard__foot">
        <span className="rj-jobcard__who">
          <span className="rj-kind">{KIND_LABEL[job.kind]}</span>
          <span>by {job.posterName}</span>
          {job.distanceKm !== undefined && <span>{kmAway(job.distanceKm)}</span>}
        </span>
        <span className={left.soon ? 'rj-timeleft rj-timeleft--soon' : 'rj-timeleft'}>{left.text}</span>
      </div>
    </Link>
  );
}
