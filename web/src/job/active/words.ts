import type { Job } from '@oddjobs/contracts';

/** The price the two people agreed, or the listed one when the runner claimed it as it was. */
export const priceOf = (job: Job) => job.agreedPrice ?? job.listedPrice;

/** The name a person goes by on a screen: the first word of their name. */
export const firstName = (name: string | undefined) => name?.trim().split(/\s+/)[0] || 'Someone';
