import type { Job } from '@oddjobs/contracts';

import { ButtonLink } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { CheckIcon } from '../../components/Icons';
import { Price } from '../../components/Price';
import { useWords } from '../../lib/words';
import { repostOf } from '../../post/check';
import { RateJob } from './RateJob';
import type { Role } from './screenLog';
import { firstName, priceOf } from './words';

/** For the poster of a closed job: the same errand in the post form, ready to check and post. */
function PostAgain({ job }: { job: Job }) {
  const w = useWords();
  return (
    <ButtonLink to="/post" state={{ repost: repostOf(job) }}>
      {w.postAgain}
    </ButtonLink>
  );
}

function ToBoard({ kind = 'secondary' }: { kind?: 'primary' | 'secondary' }) {
  const w = useWords();
  return (
    <ButtonLink to="/" kind={kind}>
      {w.backToBoard}
    </ButtonLink>
  );
}

/** The end of a job for its two people: the price, and who pays whom. A job that paid nothing says thanks. */
export function DoneView({ job, role }: { job: Job; role: Exclude<Role, 'other'> }) {
  const price = priceOf(job);
  const poster = firstName(job.posterName);
  const runner = firstName(job.runnerName);
  const paid = role === 'poster' ? `Pay ${runner} in cash or by UPI.` : `Collect it from ${poster} in cash or by UPI.`;
  const thanks = role === 'poster' ? `${runner} did this one as a favour. Say thanks.` : `Thanks for helping ${poster} out.`;
  const w = useWords();

  return (
    <div className="rj-done">
      <span className="rj-done__stamp">
        <CheckIcon size={36} />
      </span>
      <h2 className="rj-done__title">{w.done}</h2>
      <p className="rj-done__job">{job.title}</p>
      <Price amount={price} size="large" />
      <p className="rj-done__pay">{price === 0 ? thanks : paid}</p>
      <RateJob job={job} role={role} />
      {role === 'poster' && <PostAgain job={job} />}
      <ToBoard />
    </div>
  );
}

/** One calm line for a job the person can do nothing on, and the way back to the board. */
export function CalmLine({ title, children }: { title: string; children?: string }) {
  return (
    <EmptyState title={title} action={<ToBoard kind="primary" />}>
      {children}
    </EmptyState>
  );
}

export function CancelledView({ job, role }: { job: Job; role: Role }) {
  const line = { poster: 'Nobody is coming for it now.', runner: `${firstName(job.posterName)} cancelled it. You don't need to go.`, other: undefined }[role];
  if (role === 'poster') {
    return (
      <EmptyState title="This job was cancelled" action={<div className="rj-done__again"><PostAgain job={job} /><ToBoard /></div>}>
        {line}
      </EmptyState>
    );
  }
  return <CalmLine title="This job was cancelled">{line}</CalmLine>;
}
