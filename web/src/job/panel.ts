import type { Job, Offer, PersonRecord } from '@oddjobs/contracts';

/** What the job page hands the panel of a job. `OpenJob` gets a job that is OPEN, `ActiveJob` every other one. */
export interface JobPanelProps {
  job: Job;
  /** The offers the API showed this person: every offer for the poster, their own for a runner. */
  offers: Offer[];
  /** Reads the job again at once. The screen stays as it is until the answer comes. */
  refresh: () => void;
  /** Puts one sentence above the panel. It stays when the job moves to the other panel. No argument takes it away. */
  say: (sentence?: string) => void;
  /** The thumbs of the people the job names, for those who have any. */
  records?: Record<string, PersonRecord>;
}
