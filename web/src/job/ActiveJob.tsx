import { EmptyState } from '../components/EmptyState';
import type { JobPanelProps } from './panel';

/** A job that left OPEN: pickup, the code, done and cancelled. Task C4 replaces the body. */
export function ActiveJob({ job }: JobPanelProps) {
  return <EmptyState title={job.title}>You will pick up and hand over this job here.</EmptyState>;
}
