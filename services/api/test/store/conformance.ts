import { ulid } from 'ulid';
import { describe, expect, it, vi } from 'vitest';
import { BadCursor, FEED_PAGE_SIZE, type Store, type StoredJob } from '../../src/store/store';
import { aJob, anOffer } from '../fixtures';

const minute = (n: number) => new Date(Date.UTC(2026, 11, 20, 6, n)).toISOString();

/** A board that is new for each call and that no person is on, so a run leaves nothing in a real feed. */
const itestBoard = () => `${ulid().toLowerCase()}.itest`;
const RUN_BOARD = itestBoard();

/** A job of this run: a new id, on the board of this run unless `over` names another. */
const newJob: typeof aJob = (over = {}, rest = {}) => aJob({ jobId: ulid(), campus: RUN_BOARD, ...over }, rest);

/** The feed and `mine` read indexes, which a real table fills a moment after the write. */
const settled = (check: () => Promise<void>) => vi.waitFor(check, { timeout: 4_000, interval: 50 });

/**
 * What `Store` promises, for any store. Every test makes its own job ids and users, and every job
 * is on a board that is new for the run and ends in `.itest`, so the suite can run again and again
 * on the table of a stage that people use.
 */
export function storeConformance(name: string, makeStore: () => Store | Promise<Store>): void {
  describe(`${name} keeps the promises of Store`, () => {
    describe('jobs', () => {
      it('reads back a new job whole, and reads nothing for an id that is not there', async () => {
        const store = await makeStore();
        const stored = newJob({ handoffCode: '4821', dropExact: 'Room 12' }, { place: { lat: 28.61, lon: 77.21 }, wrongTries: 2 });
        await store.createJob(stored);
        expect(await store.getJob(stored.job.jobId)).toEqual(stored);
        expect(await store.getJob(ulid())).toBeUndefined();
      });

      it('reads back a job with no place without a place', async () => {
        const store = await makeStore();
        const stored = newJob();
        await store.createJob(stored);
        const read = await store.getJob(stored.job.jobId);
        expect(read).toEqual(stored);
        expect(read).not.toHaveProperty('place');
      });

      it('throws on a second job with the same id and keeps the first', async () => {
        const store = await makeStore();
        const first = newJob({ title: 'The first' });
        await store.createJob(first);
        await expect(store.createJob(aJob({ ...first.job, title: 'The second' }))).rejects.toThrow();
        expect(await store.getJob(first.job.jobId)).toEqual(first);
      });

      it('hands out copies, so a change to a value that went in or came out changes nothing stored', async () => {
        const store = await makeStore();
        const stored = newJob();
        const jobId = stored.job.jobId;
        await store.createJob(stored);
        stored.job.title = 'Changed after the create';
        const read = await store.getJob(jobId);
        expect(read?.job.title).toBe('Maggi from the night canteen');
        if (read) read.job.status = 'DONE';
        expect((await store.getJob(jobId))?.job.status).toBe('OPEN');
      });

      it('replaces the job when the stored version is the expected one', async () => {
        const store = await makeStore();
        const stored = newJob();
        await store.createJob(stored);
        const next = aJob({ ...stored.job, status: 'ASSIGNED', runnerId: 'runner-a', version: 2 }, { wrongTries: 3 });
        expect(await store.writeJob(next, 1)).toBe('ok');
        expect(await store.getJob(stored.job.jobId)).toEqual(next);
      });

      it('answers conflict to a write with an old version and changes nothing', async () => {
        const store = await makeStore();
        const stored = newJob({ version: 2 });
        await store.createJob(stored);
        const late = aJob({ ...stored.job, status: 'CANCELLED', version: 2 });
        expect(await store.writeJob(late, 1)).toBe('conflict');
        expect(await store.getJob(stored.job.jobId)).toEqual(stored);
      });

      it('answers conflict to a write of a job that is not there and creates nothing', async () => {
        const store = await makeStore();
        const ghost = newJob({ version: 2 });
        expect(await store.writeJob(ghost, 1)).toBe('conflict');
        expect(await store.getJob(ghost.job.jobId)).toBeUndefined();
      });

      it('lets one of two writes from the same version through', async () => {
        const store = await makeStore();
        const stored = newJob();
        await store.createJob(stored);
        const a = aJob({ ...stored.job, status: 'ASSIGNED', runnerId: 'runner-a', version: 2 });
        const b = aJob({ ...stored.job, status: 'ASSIGNED', runnerId: 'runner-b', version: 2 });
        const results = await Promise.all([store.writeJob(a, 1), store.writeJob(b, 1)]);
        expect([...results].sort()).toEqual(['conflict', 'ok']);
        const winner = results[0] === 'ok' ? a : b;
        expect(await store.getJob(stored.job.jobId)).toEqual(winner);
      });
    });

    describe('offers', () => {
      it('creates an offer on an OPEN job and reads it back', async () => {
        const store = await makeStore();
        const { job } = newJob();
        await store.createJob({ job, wrongTries: 0 });
        const offer = anOffer({ jobId: job.jobId });
        expect(await store.createOffer(offer)).toBe('ok');
        expect(await store.getOffer(job.jobId, 'runner-a')).toEqual(offer);
        expect(await store.getOffer(job.jobId, 'runner-b')).toBeUndefined();
      });

      it('answers exists to a second offer from the same runner and keeps the first', async () => {
        const store = await makeStore();
        const { job } = newJob();
        await store.createJob({ job, wrongTries: 0 });
        const first = anOffer({ jobId: job.jobId, price: 25 });
        expect(await store.createOffer(first)).toBe('ok');
        expect(await store.createOffer(anOffer({ jobId: job.jobId, price: 40 }))).toBe('exists');
        expect(await store.getOffer(job.jobId, 'runner-a')).toEqual(first);
      });

      it('gives one ok and one exists to two creates of one offer at the same time', async () => {
        const store = await makeStore();
        const { job } = newJob();
        await store.createJob({ job, wrongTries: 0 });
        const offer = anOffer({ jobId: job.jobId });
        const results = await Promise.all([store.createOffer(offer), store.createOffer(offer)]);
        expect([...results].sort()).toEqual(['exists', 'ok']);
      });

      it('lets two runners each make an offer on one job', async () => {
        const store = await makeStore();
        const { job } = newJob();
        await store.createJob({ job, wrongTries: 0 });
        expect(await store.createOffer(anOffer({ jobId: job.jobId, runnerId: 'runner-a' }))).toBe('ok');
        expect(await store.createOffer(anOffer({ jobId: job.jobId, runnerId: 'runner-b' }))).toBe('ok');
      });

      for (const status of ['ASSIGNED', 'PICKED_UP', 'DONE', 'CANCELLED'] as const) {
        it(`refuses an offer on a job that is ${status} and stores none`, async () => {
          const store = await makeStore();
          const { job } = newJob({ status });
          await store.createJob({ job, wrongTries: 0 });
          expect(await store.createOffer(anOffer({ jobId: job.jobId }))).toBe('job_not_open');
          expect(await store.getOffer(job.jobId, 'runner-a')).toBeUndefined();
        });
      }

      it('refuses an offer on a job that is not there', async () => {
        const store = await makeStore();
        const jobId = ulid();
        expect(await store.createOffer(anOffer({ jobId }))).toBe('job_not_open');
        expect(await store.getOffer(jobId, 'runner-a')).toBeUndefined();
      });

      it('replaces the offer when the stored version is the expected one', async () => {
        const store = await makeStore();
        const { job } = newJob();
        await store.createJob({ job, wrongTries: 0 });
        const offer = anOffer({ jobId: job.jobId });
        await store.createOffer(offer);
        const next = anOffer({ ...offer, price: 28, round: 2, lastProposedBy: 'POSTER', version: 2 });
        expect(await store.writeOffer(next, 1)).toBe('ok');
        expect(await store.getOffer(job.jobId, 'runner-a')).toEqual(next);
      });

      it('answers conflict to an offer write with an old version and changes nothing', async () => {
        const store = await makeStore();
        const { job } = newJob();
        await store.createJob({ job, wrongTries: 0 });
        const offer = anOffer({ jobId: job.jobId, version: 2 });
        await store.createOffer(offer);
        expect(await store.writeOffer(anOffer({ ...offer, status: 'DECLINED' }), 1)).toBe('conflict');
        expect(await store.getOffer(job.jobId, 'runner-a')).toEqual(offer);
      });

      for (const status of ['ASSIGNED', 'PICKED_UP', 'DONE', 'CANCELLED'] as const) {
        it(`answers job_not_open to an offer write once its job is ${status}, and changes nothing`, async () => {
          const store = await makeStore();
          const stored = newJob();
          await store.createJob(stored);
          const offer = anOffer({ jobId: stored.job.jobId });
          await store.createOffer(offer);
          await store.writeJob(aJob({ ...stored.job, status, version: 2 }), 1);
          const next = anOffer({ ...offer, price: 28, round: 2, lastProposedBy: 'POSTER', version: 2 });
          expect(await store.writeOffer(next, 1)).toBe('job_not_open');
          expect(await store.getOffer(stored.job.jobId, 'runner-a')).toEqual(offer);
        });
      }

      it('answers conflict to a write of an offer that is not there and creates nothing', async () => {
        const store = await makeStore();
        const { job } = newJob();
        await store.createJob({ job, wrongTries: 0 });
        expect(await store.writeOffer(anOffer({ jobId: job.jobId, version: 2 }), 1)).toBe('conflict');
        expect(await store.getOffer(job.jobId, 'runner-a')).toBeUndefined();
      });

      it('reads a job with every offer on it in the order of runnerId, and nothing for an id that is not there', async () => {
        const store = await makeStore();
        const stored = newJob();
        const jobId = stored.job.jobId;
        await store.createJob(stored);
        expect(await store.getJobWithOffers(jobId)).toEqual({ stored, offers: [] });
        const b = anOffer({ jobId, runnerId: 'runner-b' });
        const a = anOffer({ jobId, runnerId: 'runner-a' });
        await store.createOffer(b);
        await store.createOffer(a);
        const other = newJob();
        await store.createJob(other);
        await store.createOffer(anOffer({ jobId: other.job.jobId, runnerId: 'runner-c' }));
        expect(await store.getJobWithOffers(jobId)).toEqual({ stored, offers: [a, b] });
        expect(await store.getJobWithOffers(ulid())).toBeUndefined();
      });
    });

    describe('the write of a job and an offer', () => {
      async function seeded(store: Store) {
        const stored = newJob();
        const offer = anOffer({ jobId: stored.job.jobId });
        await store.createJob(stored);
        await store.createOffer(offer);
        const nextJob = aJob({ ...stored.job, status: 'ASSIGNED', runnerId: 'runner-a', agreedPrice: 25, version: 2 });
        const nextOffer = anOffer({ ...offer, status: 'ACCEPTED', version: 2 });
        return { stored, offer, nextJob, nextOffer, jobId: stored.job.jobId };
      }

      it('changes both when both versions are the expected ones', async () => {
        const store = await makeStore();
        const { nextJob, nextOffer, jobId } = await seeded(store);
        expect(await store.writeJobAndOffer(nextJob, 1, nextOffer, 1)).toBe('ok');
        expect(await store.getJob(jobId)).toEqual(nextJob);
        expect(await store.getOffer(jobId, 'runner-a')).toEqual(nextOffer);
      });

      it('changes neither and answers job_conflict when the job version is old', async () => {
        const store = await makeStore();
        const { stored, offer, nextJob, nextOffer, jobId } = await seeded(store);
        expect(await store.writeJobAndOffer(nextJob, 7, nextOffer, 1)).toBe('job_conflict');
        expect(await store.getJob(jobId)).toEqual(stored);
        expect(await store.getOffer(jobId, 'runner-a')).toEqual(offer);
      });

      it('changes neither and answers offer_conflict when the offer version is old', async () => {
        const store = await makeStore();
        const { stored, offer, nextJob, nextOffer, jobId } = await seeded(store);
        expect(await store.writeJobAndOffer(nextJob, 1, nextOffer, 7)).toBe('offer_conflict');
        expect(await store.getJob(jobId)).toEqual(stored);
        expect(await store.getOffer(jobId, 'runner-a')).toEqual(offer);
      });

      it('answers job_conflict when both versions are old', async () => {
        const store = await makeStore();
        const { stored, offer, nextJob, nextOffer, jobId } = await seeded(store);
        expect(await store.writeJobAndOffer(nextJob, 7, nextOffer, 7)).toBe('job_conflict');
        expect(await store.getJob(jobId)).toEqual(stored);
        expect(await store.getOffer(jobId, 'runner-a')).toEqual(offer);
      });

      it('answers offer_conflict and leaves the job when the offer is not there', async () => {
        const store = await makeStore();
        const stored = newJob();
        await store.createJob(stored);
        const nextJob = aJob({ ...stored.job, status: 'ASSIGNED', runnerId: 'runner-a', version: 2 });
        const nextOffer = anOffer({ jobId: stored.job.jobId, status: 'ACCEPTED', version: 2 });
        expect(await store.writeJobAndOffer(nextJob, 1, nextOffer, 1)).toBe('offer_conflict');
        expect(await store.getJob(stored.job.jobId)).toEqual(stored);
        expect(await store.getOffer(stored.job.jobId, 'runner-a')).toBeUndefined();
      });

      it('lets one of two accepts of different offers on one job through, and changes only its offer', async () => {
        const store = await makeStore();
        const stored = newJob();
        const jobId = stored.job.jobId;
        await store.createJob(stored);
        const offerA = anOffer({ jobId, runnerId: 'runner-a' });
        const offerB = anOffer({ jobId, runnerId: 'runner-b' });
        await store.createOffer(offerA);
        await store.createOffer(offerB);
        const jobFor = (runnerId: string) => aJob({ ...stored.job, status: 'ASSIGNED', runnerId, version: 2 });
        const accepted = (offer: typeof offerA) => anOffer({ ...offer, status: 'ACCEPTED', version: 2 });
        const results = await Promise.all([
          store.writeJobAndOffer(jobFor('runner-a'), 1, accepted(offerA), 1),
          store.writeJobAndOffer(jobFor('runner-b'), 1, accepted(offerB), 1),
        ]);
        expect([...results].sort()).toEqual(['job_conflict', 'ok']);
        const aWon = results[0] === 'ok';
        expect((await store.getJob(jobId))?.job.runnerId).toBe(aWon ? 'runner-a' : 'runner-b');
        expect(await store.getOffer(jobId, 'runner-a')).toEqual(aWon ? accepted(offerA) : offerA);
        expect(await store.getOffer(jobId, 'runner-b')).toEqual(aWon ? offerB : accepted(offerB));
      });
    });

    describe('the feed', () => {
      it('holds only the OPEN jobs of one board, newest first, expired ones included', async () => {
        const store = await makeStore();
        const board = itestBoard();
        const other = itestBoard();
        const older = newJob({ campus: board, createdAt: minute(1) });
        const expired = newJob({ campus: board, createdAt: minute(2), deadline: '2020-01-01T00:00:00.000Z' });
        const newest = newJob({ campus: board, createdAt: minute(3) }, { place: { lat: 28.61, lon: 77.21 } });
        const taken = newJob({ campus: board, createdAt: minute(4), status: 'ASSIGNED', runnerId: 'runner-a' });
        const elsewhere = newJob({ campus: other, createdAt: minute(5) });
        for (const stored of [expired, taken, newest, elsewhere, older]) await store.createJob(stored);
        await settled(async () => expect(await store.feedPage(board)).toEqual({ jobs: [newest, expired, older] }));
        await settled(async () => expect(await store.feedPage(other)).toEqual({ jobs: [elsewhere] }));
        expect(await store.feedPage(itestBoard())).toEqual({ jobs: [] });
      });

      it('drops a job that leaves OPEN and takes back a job that returns to OPEN', async () => {
        const store = await makeStore();
        const board = itestBoard();
        const stored = newJob({ campus: board });
        await store.createJob(stored);
        await settled(async () => expect((await store.feedPage(board)).jobs).toEqual([stored]));
        const assigned = aJob({ ...stored.job, status: 'ASSIGNED', runnerId: 'runner-a', version: 2 });
        expect(await store.writeJob(assigned, 1)).toBe('ok');
        await settled(async () => expect((await store.feedPage(board)).jobs).toEqual([]));
        const released = aJob({ ...stored.job, version: 3 });
        expect(await store.writeJob(released, 2)).toBe('ok');
        await settled(async () => expect((await store.feedPage(board)).jobs).toEqual([released]));
      });

      it('pages with a cursor: a full page, then the rest, each job once and newest first', async () => {
        const store = await makeStore();
        const board = itestBoard();
        const total = FEED_PAGE_SIZE + 3;
        // The two oldest share a createdAt, so the order between them is the order of their ids.
        const all = Array.from({ length: total }, (_, i) =>
          newJob({ campus: board, createdAt: minute(Math.max(i, 1)) }),
        );
        for (const stored of all) await store.createJob(stored);
        const key = ({ job }: StoredJob) => `${job.createdAt}#${job.jobId}`;
        const newestFirst = [...all].sort((a, b) => (key(a) < key(b) ? 1 : -1)).map((s) => s.job.jobId);

        await settled(async () => {
          const first = await store.feedPage(board);
          expect(first.jobs).toHaveLength(FEED_PAGE_SIZE);
          expect(typeof first.nextCursor).toBe('string');
          const second = await store.feedPage(board, first.nextCursor);
          expect(second.jobs).toHaveLength(3);
          expect(second.nextCursor).toBeUndefined();
          expect([...first.jobs, ...second.jobs].map((s) => s.job.jobId)).toEqual(newestFirst);
        });
      });

      it('rejects a cursor that it did not issue with BadCursor', async () => {
        const store = await makeStore();
        await expect(store.feedPage(itestBoard(), 'not-a-cursor')).rejects.toBeInstanceOf(BadCursor);
      });
    });

    describe('thumbs', () => {
      const doneJob = () => newJob({ status: 'DONE', runnerId: `runner-${ulid()}`, agreedPrice: 30, version: 4 });

      it('writes the job and counts the thumb on the record of the person rated, together', async () => {
        const store = await makeStore();
        const stored = doneJob();
        await store.createJob(stored);
        const subject = stored.job.runnerId!;
        const next = aJob({ ...stored.job, posterThumb: 'UP', version: 5 });
        expect(await store.rate(next, 4, subject, 'UP')).toBe('ok');
        expect((await store.getJob(stored.job.jobId))?.job.posterThumb).toBe('UP');
        expect(await store.records([subject])).toEqual({ [subject]: { up: 1, down: 0 } });
      });

      it('adds up the thumbs of one person over many jobs', async () => {
        const store = await makeStore();
        const subject = `runner-${ulid()}`;
        for (const thumb of ['UP', 'UP', 'DOWN'] as const) {
          const stored = newJob({ status: 'DONE', runnerId: subject, version: 4 });
          await store.createJob(stored);
          expect(await store.rate(aJob({ ...stored.job, posterThumb: thumb, version: 5 }), 4, subject, thumb)).toBe('ok');
        }
        expect(await store.records([subject])).toEqual({ [subject]: { up: 2, down: 1 } });
      });

      it('answers conflict to an old version, and changes neither the job nor the record', async () => {
        const store = await makeStore();
        const stored = doneJob();
        await store.createJob(stored);
        const subject = stored.job.runnerId!;
        expect(await store.rate(aJob({ ...stored.job, posterThumb: 'DOWN', version: 4 }), 3, subject, 'DOWN')).toBe('conflict');
        expect((await store.getJob(stored.job.jobId))?.job.posterThumb).toBeUndefined();
        expect(await store.records([subject])).toEqual({});
      });

      it('lets one of two rates from the same version through, and counts one thumb', async () => {
        const store = await makeStore();
        const stored = doneJob();
        await store.createJob(stored);
        const subject = stored.job.runnerId!;
        const next = aJob({ ...stored.job, posterThumb: 'UP', version: 5 });
        const answers = await Promise.all([store.rate(next, 4, subject, 'UP'), store.rate(next, 4, subject, 'UP')]);
        expect(answers.sort()).toEqual(['conflict', 'ok']);
        expect(await store.records([subject])).toEqual({ [subject]: { up: 1, down: 0 } });
      });

      it('leaves a person with no thumb out of the records', async () => {
        const store = await makeStore();
        expect(await store.records([`nobody-${ulid()}`])).toEqual({});
        expect(await store.records([])).toEqual({});
      });
    });

    describe('the count of a day', () => {
      it('adds up the errands and the pay of one board on one day, and keeps other days and boards apart', async () => {
        const store = await makeStore();
        const board = itestBoard();
        expect(await store.today(board, '2026-12-20')).toEqual({ done: 0, paid: 0 });
        await store.countDone(board, '2026-12-20', 30);
        await store.countDone(board, '2026-12-20', 0);
        await store.countDone(board, '2026-12-21', 15);
        await store.countDone(itestBoard(), '2026-12-20', 99);
        expect(await store.today(board, '2026-12-20')).toEqual({ done: 2, paid: 30 });
        expect(await store.today(board, '2026-12-21')).toEqual({ done: 1, paid: 15 });
      });

      it('loses no count when many land at once', async () => {
        const store = await makeStore();
        const board = itestBoard();
        await Promise.all(Array.from({ length: 10 }, () => store.countDone(board, '2026-12-20', 5)));
        expect(await store.today(board, '2026-12-20')).toEqual({ done: 10, paid: 50 });
      });
    });

    describe('mine', () => {
      it('finds a job by its poster, by its runner and by an offer, and nothing of anyone else', async () => {
        const store = await makeStore();
        const me = `user-${ulid()}`;
        const them = `user-${ulid()}`;
        const posted = newJob({ posterId: me });
        const running = newJob({ posterId: them, status: 'ASSIGNED', runnerId: me, handoffCode: '4821' });
        const offeredOn = newJob({ posterId: them });
        const theirs = newJob({ posterId: them, status: 'ASSIGNED', runnerId: them });
        for (const stored of [posted, running, offeredOn, theirs]) await store.createJob(stored);
        const offer = anOffer({ jobId: offeredOn.job.jobId, runnerId: me });
        await store.createOffer(offer);
        await store.createOffer(anOffer({ jobId: offeredOn.job.jobId, runnerId: them }));

        await settled(async () =>
          expect(await store.mine(me)).toEqual({
            posted: [posted.job],
            running: [running.job],
            offered: [{ job: offeredOn.job, offer }],
          }),
        );
        expect(await store.mine(`user-${ulid()}`)).toEqual({ posted: [], running: [], offered: [] });
      });

      it('orders posted by createdAt, running by updatedAt and offered by the createdAt of the offer, newest first', async () => {
        const store = await makeStore();
        const me = `user-${ulid()}`;
        const postedOld = newJob({ posterId: me, createdAt: minute(1) });
        const postedNew = newJob({ posterId: me, createdAt: minute(2) });
        const ranOld = newJob({ status: 'DONE', runnerId: me, createdAt: minute(9), updatedAt: minute(10) });
        const ranNew = newJob({ status: 'PICKED_UP', runnerId: me, createdAt: minute(3), updatedAt: minute(20) });
        const jobA = newJob({ createdAt: minute(30) });
        const jobB = newJob({ createdAt: minute(4) });
        for (const stored of [postedOld, postedNew, ranOld, ranNew, jobA, jobB]) await store.createJob(stored);
        const offerOld = anOffer({ jobId: jobA.job.jobId, runnerId: me, createdAt: minute(31) });
        const offerNew = anOffer({ jobId: jobB.job.jobId, runnerId: me, createdAt: minute(40) });
        await store.createOffer(offerOld);
        await store.createOffer(offerNew);

        await settled(async () => {
          const mine = await store.mine(me);
          expect(mine.posted).toEqual([postedNew.job, postedOld.job]);
          expect(mine.running).toEqual([ranNew.job, ranOld.job]);
          expect(mine.offered).toEqual([
            { job: jobB.job, offer: offerNew },
            { job: jobA.job, offer: offerOld },
          ]);
        });
      });

      it('follows the runner of a job: in running once assigned, out of it once released', async () => {
        const store = await makeStore();
        const me = `user-${ulid()}`;
        const stored = newJob();
        await store.createJob(stored);
        expect((await store.mine(me)).running).toEqual([]);
        const assigned = aJob({ ...stored.job, status: 'ASSIGNED', runnerId: me, version: 2, updatedAt: minute(5) });
        await store.writeJob(assigned, 1);
        await settled(async () => expect((await store.mine(me)).running).toEqual([assigned.job]));
        const { runnerId: _gone, ...open } = assigned.job;
        await store.writeJob(aJob({ ...open, status: 'OPEN', version: 3 }), 2);
        await settled(async () => expect((await store.mine(me)).running).toEqual([]));
      });

      it('shows the latest state of an offer and of its job', async () => {
        const store = await makeStore();
        const me = `user-${ulid()}`;
        const stored = newJob();
        await store.createJob(stored);
        const offer = anOffer({ jobId: stored.job.jobId, runnerId: me });
        await store.createOffer(offer);
        const nextJob = aJob({ ...stored.job, status: 'ASSIGNED', runnerId: me, version: 2 });
        const nextOffer = anOffer({ ...offer, status: 'ACCEPTED', version: 2 });
        await store.writeJobAndOffer(nextJob, 1, nextOffer, 1);
        await settled(async () => {
          const mine = await store.mine(me);
          expect(mine.offered).toEqual([{ job: nextJob.job, offer: nextOffer }]);
          expect(mine.running).toEqual([nextJob.job]);
        });
      });
    });
  });
}
