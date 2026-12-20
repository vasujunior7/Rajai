import { EmptyState } from '../components/EmptyState';
import type { JobPanelProps } from './panel';

/** An OPEN job: claim and haggle. Task C3 replaces the body. */
export function OpenJob({ job }: JobPanelProps) {
  return <EmptyState title={job.title}>You will claim this job here, or offer another price.</EmptyState>;
}
