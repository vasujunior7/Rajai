import { useEffect } from 'react';

import { useViewer } from '../app/context';
import './active/active.css';
import { CalmLine, CancelledView, DoneView } from './active/Closed';
import { PosterView } from './active/PosterView';
import { RunnerView } from './active/RunnerView';
import { screenLog, type Role } from './active/screenLog';
import { firstName } from './active/words';
import type { JobPanelProps } from './panel';

/** A job that left OPEN, as its poster, its runner or anyone else sees it: pickup, the code, done and cancelled. */
export function ActiveJob(panel: JobPanelProps) {
  const { job } = panel;
  const viewer = useViewer();
  const role: Role = viewer.sub === job.posterId ? 'poster' : viewer.sub === job.runnerId ? 'runner' : 'other';

  useEffect(() => {
    screenLog({ event: 'job.shown', jobId: job.jobId, status: job.status, role });
  }, [job.jobId, job.status, role]);

  if (job.status === 'CANCELLED') return <CancelledView job={job} role={role} />;
  if (job.status === 'DONE') return role === 'other' ? <CalmLine title="This job is done" /> : <DoneView job={job} role={role} />;
  if (role === 'poster') return <PosterView {...panel} />;
  if (role === 'runner') return <RunnerView {...panel} />;
  return <CalmLine title={`${firstName(job.runnerName)} is on this job`} />;
}
