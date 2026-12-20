import type { Job, Offer, PersonRecord, Thumb } from '@oddjobs/contracts';
import { BadCursor, FEED_PAGE_SIZE, type Mine, type Store, type StoredJob } from './store';

const offerKey = (jobId: string, runnerId: string) => `${jobId}#${runnerId}`;
const feedKey = (job: Job) => `${job.createdAt}#${job.jobId}`;
const newestFirst =
  <T>(key: (item: T) => string) =>
  (a: T, b: T) =>
    key(a) < key(b) ? 1 : -1;

const CURSOR = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z#[0-9A-HJKMNP-TV-Z]{26}$/;
const writeCursor = (key: string) => Buffer.from(key, 'utf8').toString('base64url');

function readCursor(cursor: string): string {
  const key = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!CURSOR.test(key)) throw new BadCursor();
  return key;
}

/**
 * The store for unit tests. No method awaits between its read and its write, so each one is a
 * single step, as a conditional write on the table is.
 */
export class MemoryStore implements Store {
  private readonly jobs = new Map<string, StoredJob>();
  private readonly offers = new Map<string, Offer>();
  private readonly people = new Map<string, PersonRecord>();
  private readonly days = new Map<string, { done: number; paid: number }>();

  async createJob(stored: StoredJob): Promise<void> {
    if (this.jobs.has(stored.job.jobId)) throw new Error('memory store: the job id exists');
    this.jobs.set(stored.job.jobId, structuredClone(stored));
  }

  async getJob(jobId: string): Promise<StoredJob | undefined> {
    return structuredClone(this.jobs.get(jobId));
  }

  async getJobWithOffers(jobId: string): Promise<{ stored: StoredJob; offers: Offer[] } | undefined> {
    const stored = this.jobs.get(jobId);
    if (!stored) return undefined;
    const offers = [...this.offers.values()]
      .filter((offer) => offer.jobId === jobId)
      .sort((a, b) => (a.runnerId < b.runnerId ? -1 : 1));
    return structuredClone({ stored, offers });
  }

  async getOffer(jobId: string, runnerId: string): Promise<Offer | undefined> {
    return structuredClone(this.offers.get(offerKey(jobId, runnerId)));
  }

  async feedPage(campus: string, cursor?: string): Promise<{ jobs: StoredJob[]; nextCursor?: string }> {
    const after = cursor === undefined ? undefined : readCursor(cursor);
    const rest = [...this.jobs.values()]
      .filter(({ job }) => job.status === 'OPEN' && job.campus === campus)
      .filter(({ job }) => after === undefined || feedKey(job) < after)
      .sort(newestFirst(({ job }) => feedKey(job)));
    const jobs = rest.slice(0, FEED_PAGE_SIZE);
    const last = jobs.at(-1);
    if (rest.length <= FEED_PAGE_SIZE || !last) return { jobs: structuredClone(jobs) };
    return { jobs: structuredClone(jobs), nextCursor: writeCursor(feedKey(last.job)) };
  }

  async mine(userId: string): Promise<Mine> {
    const jobs = [...this.jobs.values()].map(({ job }) => job);
    const offered = [...this.offers.values()]
      .filter((offer) => offer.runnerId === userId)
      .sort(newestFirst((offer) => `${offer.createdAt}#${offer.jobId}`))
      .flatMap((offer) => {
        const stored = this.jobs.get(offer.jobId);
        return stored ? [{ job: stored.job, offer }] : [];
      });
    return structuredClone({
      posted: jobs.filter((job) => job.posterId === userId).sort(newestFirst(feedKey)),
      running: jobs.filter((job) => job.runnerId === userId).sort(newestFirst((job) => `${job.updatedAt}#${job.jobId}`)),
      offered,
    });
  }

  async writeJob(next: StoredJob, expectVersion: number): Promise<'ok' | 'conflict'> {
    if (this.jobs.get(next.job.jobId)?.job.version !== expectVersion) return 'conflict';
    this.jobs.set(next.job.jobId, structuredClone(next));
    return 'ok';
  }

  async createOffer(offer: Offer): Promise<'ok' | 'exists' | 'job_not_open'> {
    if (this.jobs.get(offer.jobId)?.job.status !== 'OPEN') return 'job_not_open';
    const key = offerKey(offer.jobId, offer.runnerId);
    if (this.offers.has(key)) return 'exists';
    this.offers.set(key, structuredClone(offer));
    return 'ok';
  }

  async writeOffer(next: Offer, expectVersion: number): Promise<'ok' | 'conflict' | 'job_not_open'> {
    if (this.jobs.get(next.jobId)?.job.status !== 'OPEN') return 'job_not_open';
    const key = offerKey(next.jobId, next.runnerId);
    if (this.offers.get(key)?.version !== expectVersion) return 'conflict';
    this.offers.set(key, structuredClone(next));
    return 'ok';
  }

  async writeJobAndOffer(
    nextJob: StoredJob,
    expectJobVersion: number,
    nextOffer: Offer,
    expectOfferVersion: number,
  ): Promise<'ok' | 'job_conflict' | 'offer_conflict'> {
    const key = offerKey(nextOffer.jobId, nextOffer.runnerId);
    if (this.jobs.get(nextJob.job.jobId)?.job.version !== expectJobVersion) return 'job_conflict';
    if (this.offers.get(key)?.version !== expectOfferVersion) return 'offer_conflict';
    this.jobs.set(nextJob.job.jobId, structuredClone(nextJob));
    this.offers.set(key, structuredClone(nextOffer));
    return 'ok';
  }

  async rate(next: StoredJob, expectVersion: number, subjectId: string, thumb: Thumb): Promise<'ok' | 'conflict'> {
    if (this.jobs.get(next.job.jobId)?.job.version !== expectVersion) return 'conflict';
    this.jobs.set(next.job.jobId, structuredClone(next));
    const before = this.people.get(subjectId) ?? { up: 0, down: 0 };
    this.people.set(subjectId, thumb === 'UP' ? { ...before, up: before.up + 1 } : { ...before, down: before.down + 1 });
    return 'ok';
  }

  async records(userIds: string[]): Promise<Record<string, PersonRecord>> {
    const found: Record<string, PersonRecord> = {};
    for (const id of userIds) {
      const record = this.people.get(id);
      if (record) found[id] = { ...record };
    }
    return found;
  }

  async countDone(campus: string, day: string, price: number): Promise<void> {
    const key = `${campus}#${day}`;
    const before = this.days.get(key) ?? { done: 0, paid: 0 };
    this.days.set(key, { done: before.done + 1, paid: before.paid + price });
  }

  async today(campus: string, day: string): Promise<{ done: number; paid: number }> {
    return { ...(this.days.get(`${campus}#${day}`) ?? { done: 0, paid: 0 }) };
  }
}
