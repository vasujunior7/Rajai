import { ErrorBody, FeedResponse, JobDetailResponse, JobResponse, MineResponse } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { FEED_PAGE_SIZE } from '../../../src/store/store';
import { aJob, anOffer, JOB_ID } from '../../fixtures';
import { aPostedJobIsReadByASecondPerson } from '../../jobs-flow';
import { buildKit, jobIdAt, NOW, PEOPLE } from '../kit';

type Kit = ReturnType<typeof buildKit>;

const id = (n: number) => `01JFYYYYYY${String(n).padStart(16, '0')}`;
const minute = (n: number) => new Date(Date.UTC(2026, 11, 20, 5, n)).toISOString();

const draft = (over: Record<string, unknown> = {}) => ({
  kind: 'FETCH',
  title: 'Milk from the campus parlour',
  details: 'Two packets of toned milk',
  pickup: 'Campus parlour',
  dropArea: 'BH-3',
  dropExact: 'Room 214',
  listedPrice: 20,
  deadline: '2026-12-20T06:20:00.000Z',
  ...over,
});

const errorOf = (res: { body: unknown }) => ErrorBody.parse(res.body).error;
const fieldNames = (res: { body: unknown }) => Object.keys(errorOf(res).fields ?? {}).sort();
const feedOf = (res: { body: unknown }) => FeedResponse.parse(res.body);
const text = (value: unknown) => JSON.stringify(value);

/** Every job that the store holds for a person and for the two boards of the kit. */
async function storedJobs(kit: Kit) {
  const college = await kit.store.feedPage('college.ac.in');
  const open = await kit.store.feedPage('open');
  const mine = await kit.store.mine('poster-1');
  return [...college.jobs, ...open.jobs, ...mine.posted];
}

describe('POST /v1/jobs', () => {
  it('answers 201 with the job for the poster: OPEN, version 1, on the board of the caller, with no place', async () => {
    const kit = buildKit();
    const res = await kit.send('poster', 'POST', '/v1/jobs', { body: draft({ lat: 28.61394, lon: 77.20902 }) });
    expect(res.status).toBe(201);
    const expected = {
      jobId: jobIdAt(1),
      campus: 'college.ac.in',
      kind: 'FETCH',
      title: 'Milk from the campus parlour',
      details: 'Two packets of toned milk',
      pickup: 'Campus parlour',
      dropArea: 'BH-3',
      dropExact: 'Room 214',
      listedPrice: 20,
      deadline: '2026-12-20T06:20:00.000Z',
      status: 'OPEN',
      posterId: 'poster-1',
      posterName: 'Asha',
      version: 1,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    };
    expect(res.body).toEqual({ job: expected });
    expect(jobIdAt(1)).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(await kit.store.getJob(jobIdAt(1))).toEqual({ job: expected, place: { lat: 28.61, lon: 77.21 }, wrongTries: 0 });
  });

  it('stores no place for a job that was posted without one', async () => {
    const kit = buildKit();
    await kit.send('poster', 'POST', '/v1/jobs', { body: draft() });
    expect(await kit.store.getJob(jobIdAt(1))).not.toHaveProperty('place');
  });

  it('puts the job of a person of the open board on the open board', async () => {
    const kit = buildKit();
    const res = await kit.send('outsider', 'POST', '/v1/jobs', { body: draft() });
    expect(JobResponse.parse(res.body).job).toMatchObject({ campus: 'open', posterId: 'outsider-1', posterName: 'Dev' });
  });

  it('trims the texts and gives details the empty text when none came', async () => {
    const kit = buildKit();
    const { details: _none, ...noDetails } = draft({ title: '  Milk run  ' });
    const res = await kit.send('poster', 'POST', '/v1/jobs', { body: noDetails });
    expect(JobResponse.parse(res.body).job).toMatchObject({ title: 'Milk run', details: '' });
  });

  it('logs the post as a transition from NONE to OPEN, with no text, no name and no place', async () => {
    const kit = buildKit();
    await kit.send('poster', 'POST', '/v1/jobs', { body: draft({ lat: 28.61394, lon: 77.20902 }) });
    expect(kit.lines).toContainEqual({
      event: 'job.transition',
      jobId: jobIdAt(1),
      action: 'post',
      from: 'NONE',
      to: 'OPEN',
      actorId: 'poster-1',
      requestId: 'req-123',
      stage: 'test',
    });
    expect(text(kit.lines)).not.toMatch(/Milk|parlour|Room 214|BH-3|Asha|asha@|lat|lon|28\.61|77\.2/);
  });

  it.each([
    ['an empty body', {}, ['deadline', 'dropArea', 'kind', 'listedPrice', 'pickup', 'title']],
    ['a short title', draft({ title: 'ab' }), ['title']],
    ['a price that is no whole number and an unknown kind', draft({ listedPrice: 20.5, kind: 'SELL' }), ['kind', 'listedPrice']],
    ['a price above 500', draft({ listedPrice: 501 }), ['listedPrice']],
    ['a lat with no lon', draft({ lat: 28.61 }), ['lon']],
    ['a lon with no lat', draft({ lon: 77.21 }), ['lat']],
    ['a lat outside its limits', draft({ lat: 90.5, lon: 77.21 }), ['lat']],
    ['a lon that is a text', draft({ lat: 28.61, lon: '77.21' }), ['lon']],
    ['a deadline 5 minutes ahead', draft({ deadline: '2026-12-20T06:05:00.000Z' }), ['deadline']],
    ['a deadline 25 hours ahead', draft({ deadline: '2026-12-21T07:00:00.000Z' }), ['deadline']],
    ['a deadline that is no time', draft({ deadline: 'tonight' }), ['deadline']],
  ])('answers 400 with the field names to %s, and stores nothing', async (_what, body, names) => {
    const kit = buildKit();
    const res = await kit.send('poster', 'POST', '/v1/jobs', { body });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_FAILED');
    expect(fieldNames(res)).toEqual(names);
    expect(await storedJobs(kit)).toEqual([]);
  });

  it('answers 400 with the field `body` to a request with no body', async () => {
    const kit = buildKit();
    const res = await kit.send('poster', 'POST', '/v1/jobs');
    expect(res.status).toBe(400);
    expect(fieldNames(res)).toEqual(['body']);
  });

  it.each([
    ['DRUGS', { title: 'Bring ganja from the gate' }, 'ganja', 'Rajai does not post jobs for drugs.'],
    ['WEAPONS', { details: 'and a pistol too' }, 'pistol', 'Rajai does not post jobs for weapons.'],
    [
      'PROXY',
      { title: 'mark my attendance in the 9 am class' },
      'attendance in',
      "Rajai does not post jobs for marking someone's attendance.",
    ],
    ['PROXY', { pickup: 'proxy in LT-1' }, 'proxy', "Rajai does not post jobs for marking someone's attendance."],
    ['DRUGS', { dropArea: 'weed' }, 'weed', 'Rajai does not post jobs for drugs.'],
    ['WEAPONS', { dropExact: 'next to the rifle' }, 'rifle', 'Rajai does not post jobs for weapons.'],
  ])('answers 422 ITEM_BLOCKED to a %s text, stores nothing and logs the category alone', async (category, over, term, message) => {
    const kit = buildKit();
    const res = await kit.send('poster', 'POST', '/v1/jobs', { body: draft(over) });
    expect(res.status).toBe(422);
    expect(res.body).toEqual({ error: { code: 'ITEM_BLOCKED', message, requestId: 'req-123' } });
    expect(await storedJobs(kit)).toEqual([]);
    expect(kit.lines.filter((line) => line.event === 'policy.blocked')).toEqual([
      { event: 'policy.blocked', category, requestId: 'req-123', stage: 'test' },
    ]);
    expect(kit.lines.some((line) => line.event === 'job.transition')).toBe(false);
    expect(text(kit.lines)).not.toContain(term);
    expect(text(res.body)).not.toContain(term);
  });

  it('reads each text alone, so two clean texts that would join into a refused one are posted', async () => {
    const kit = buildKit();
    const res = await kit.send('poster', 'POST', '/v1/jobs', {
      body: draft({ title: 'Please mark my', details: 'attendance sheet photo' }),
    });
    expect(res.status).toBe(201);
  });

  it('answers 400 before 422 when a field is wrong and a text is refused', async () => {
    const kit = buildKit();
    const res = await kit.send('poster', 'POST', '/v1/jobs', { body: draft({ title: 'ganja', listedPrice: -1 }) });
    expect(res.status).toBe(400);
    expect(kit.lines.some((line) => line.event === 'policy.blocked')).toBe(false);
  });
});

describe('GET /v1/jobs', () => {
  it('gives a job that one person posted to another person of the board, without the exact drop-off place', async () => {
    const kit = buildKit();
    const posted = await kit.send('poster', 'POST', '/v1/jobs', { body: draft() });
    const { job } = JobResponse.parse(posted.body);
    const { dropExact: _hidden, ...shown } = job;
    const feed = await kit.send('runnerA', 'GET', '/v1/jobs');
    expect(feed.status).toBe(200);
    expect(feed.body).toEqual({ jobs: [shown], nextCursor: null });
    expect(text(feed.body)).not.toMatch(/dropExact|Room 214/);
    expect(feedOf(await kit.send('poster', 'GET', '/v1/jobs')).jobs).toEqual([job]);
  });

  it('runs the whole of task B2 on the store in memory', async () => {
    const kit = buildKit();
    await aPostedJobIsReadByASecondPerson({
      send: (who, method, path, opts) => kit.send(who === PEOPLE.poster ? 'poster' : 'runnerA', method, path, opts),
      store: kit.store,
      poster: PEOPLE.poster,
      reader: PEOPLE.runnerA,
      board: 'college.ac.in',
      now: NOW,
    });
  });

  it('holds only the board of the caller', async () => {
    const kit = buildKit();
    await kit.send('poster', 'POST', '/v1/jobs', { body: draft() });
    await kit.send('outsider', 'POST', '/v1/jobs', { body: draft({ title: 'Lend a controller' }) });
    expect(feedOf(await kit.send('runnerA', 'GET', '/v1/jobs')).jobs.map((job) => job.jobId)).toEqual([jobIdAt(1)]);
    expect(feedOf(await kit.send('outsider', 'GET', '/v1/jobs')).jobs.map((job) => job.jobId)).toEqual([jobIdAt(2)]);
  });

  it('leaves out an expired job, from the moment of its deadline', async () => {
    const kit = buildKit();
    await kit.send('poster', 'POST', '/v1/jobs', { body: draft() });
    kit.clock.now = new Date('2026-12-20T06:19:59.999Z');
    expect(feedOf(await kit.send('runnerA', 'GET', '/v1/jobs')).jobs).toHaveLength(1);
    kit.clock.now = new Date('2026-12-20T06:20:00.000Z');
    expect(await kit.send('runnerA', 'GET', '/v1/jobs')).toEqual({ status: 200, body: { jobs: [], nextCursor: null } });
  });

  it('leaves out a job that left OPEN', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob({ status: 'ASSIGNED', runnerId: 'runner-b' }));
    await kit.store.createJob(aJob({ jobId: id(2), status: 'CANCELLED' }));
    expect(feedOf(await kit.send('runnerA', 'GET', '/v1/jobs')).jobs).toEqual([]);
  });

  it('pages newest first with a cursor, and answers null for the cursor of the last page', async () => {
    const kit = buildKit();
    const total = FEED_PAGE_SIZE + 3;
    for (let n = 1; n <= total; n += 1) await kit.store.createJob(aJob({ jobId: id(n), createdAt: minute(n) }));
    const first = feedOf(await kit.send('runnerA', 'GET', '/v1/jobs'));
    expect(first.jobs).toHaveLength(FEED_PAGE_SIZE);
    expect(typeof first.nextCursor).toBe('string');
    const second = feedOf(await kit.send('runnerA', 'GET', '/v1/jobs', { query: { cursor: first.nextCursor ?? '' } }));
    expect(second.nextCursor).toBeNull();
    const newestFirst = Array.from({ length: total }, (_, i) => id(total - i));
    expect([...first.jobs, ...second.jobs].map((job) => job.jobId)).toEqual(newestFirst);
  });

  it('can answer a page with no job while the cursor still points at more', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob({ jobId: id(1), createdAt: minute(1) }));
    for (let n = 2; n <= FEED_PAGE_SIZE + 1; n += 1) {
      await kit.store.createJob(aJob({ jobId: id(n), createdAt: minute(n), deadline: '2026-12-20T05:59:00.000Z' }));
    }
    const first = feedOf(await kit.send('runnerA', 'GET', '/v1/jobs'));
    expect(first.jobs).toEqual([]);
    expect(typeof first.nextCursor).toBe('string');
    const second = feedOf(await kit.send('runnerA', 'GET', '/v1/jobs', { query: { cursor: first.nextCursor ?? '' } }));
    expect(second.jobs.map((job) => job.jobId)).toEqual([id(1)]);
    expect(second.nextCursor).toBeNull();
  });

  it('answers 400 with the field `cursor` to a cursor that is not one of its own', async () => {
    const kit = buildKit();
    const res = await kit.send('runnerA', 'GET', '/v1/jobs', { query: { cursor: 'not-a-cursor' } });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_FAILED');
    expect(fieldNames(res)).toEqual(['cursor']);
  });

  it('reads an empty cursor as no cursor', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob());
    const res = await kit.send('runnerA', 'GET', '/v1/jobs', { query: { cursor: '' } });
    expect(feedOf(res).jobs.map((job) => job.jobId)).toEqual([JOB_ID]);
  });

  it.each([
    [{ lat: '28.61' }, ['lon']],
    [{ lon: '77.21' }, ['lat']],
    [{ lat: '91', lon: '77.21' }, ['lat']],
    [{ lat: '28.61', lon: 'east' }, ['lon']],
    [{ lat: '', lon: '' }, ['lat', 'lon']],
  ])('answers 400 with the field names to the place %j', async (query, names) => {
    const kit = buildKit();
    const res = await kit.send('runnerA', 'GET', '/v1/jobs', { query });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_FAILED');
    expect(fieldNames(res)).toEqual(names);
  });

  describe('for a caller who sends a place', () => {
    const HERE = { lat: '28.61', lon: '77.21' };
    // One degree of latitude is 111.195 km on the sphere that `distanceKm` uses.
    const north = (km: number) => ({ lat: 28.61 + km / 111.195, lon: 77.21 });

    it('keeps a job 3.9 km away with distanceKm, leaves out a job 4.1 km away and keeps a job with no place', async () => {
      const kit = buildKit();
      await kit.store.createJob(aJob({ jobId: id(1), createdAt: minute(1) }, { place: north(3.9) }));
      await kit.store.createJob(aJob({ jobId: id(2), createdAt: minute(2) }, { place: north(4.1) }));
      await kit.store.createJob(aJob({ jobId: id(3), createdAt: minute(3) }));
      const res = await kit.send('runnerA', 'GET', '/v1/jobs', { query: HERE });
      expect(feedOf(res).jobs.map((job) => [job.jobId, job.distanceKm])).toEqual([
        [id(1), 3.9],
        [id(3), undefined],
      ]);
      const noPlace = (res.body as { jobs: object[] }).jobs[1];
      expect(noPlace).not.toHaveProperty('distanceKm');
    });

    it('orders the jobs with a distance nearest first, two of one distance newest first, and the others after them newest first', async () => {
      const kit = buildKit();
      const places = [north(0), north(2.48), undefined, north(0.3), north(2.52), undefined];
      for (const [i, place] of places.entries()) {
        await kit.store.createJob(aJob({ jobId: id(i + 1), createdAt: minute(i + 1) }, place ? { place } : {}));
      }
      const res = await kit.send('runnerA', 'GET', '/v1/jobs', { query: HERE });
      expect(feedOf(res).jobs.map((job) => [job.jobId, job.distanceKm])).toEqual([
        [id(1), 0],
        [id(4), 0.3],
        [id(5), 2.5],
        [id(2), 2.5],
        [id(6), undefined],
        [id(3), undefined],
      ]);
    });

    it('gives no distance to a caller who sends no place', async () => {
      const kit = buildKit();
      await kit.store.createJob(aJob({}, { place: north(1) }));
      const res = await kit.send('runnerA', 'GET', '/v1/jobs');
      expect(feedOf(res).jobs.map((job) => job.jobId)).toEqual([JOB_ID]);
      expect(text(res.body)).not.toContain('distanceKm');
    });

    it('puts no lat and no lon into an answer or a log line', async () => {
      const kit = buildKit();
      await kit.send('poster', 'POST', '/v1/jobs', { body: draft({ lat: 28.62, lon: 77.22 }) });
      const feed = await kit.send('runnerA', 'GET', '/v1/jobs', { query: HERE });
      const one = await kit.send('runnerA', 'GET', `/v1/jobs/${jobIdAt(1)}`);
      const mine = await kit.send('poster', 'GET', '/v1/jobs/mine');
      expect(feedOf(feed).jobs[0]?.distanceKm).toBe(1.5);
      for (const res of [feed, one, mine]) expect(text(res.body)).not.toMatch(/"lat"|"lon"|"place"|28\.6|77\.2/);
      expect(text(kit.lines)).not.toMatch(/lat|lon|28\.6|77\.2/);
    });
  });
});

describe('GET /v1/jobs/mine', () => {
  it('gives a person with nothing three empty lists', async () => {
    const kit = buildKit();
    expect(await kit.send('runnerA', 'GET', '/v1/jobs/mine')).toEqual({
      status: 200,
      body: { posted: [], running: [], offered: [] },
    });
  });

  it('holds the jobs the caller posted, the jobs the caller runs and the offers the caller made, each as the caller may see it', async () => {
    const kit = buildKit();
    const posted = aJob({ jobId: id(1), posterId: 'runner-a', dropExact: 'Room 1', createdAt: minute(1) });
    const running = aJob({
      jobId: id(2),
      status: 'ASSIGNED',
      runnerId: 'runner-a',
      runnerName: 'Bala',
      agreedPrice: 30,
      handoffCode: '4821',
      dropExact: 'Room 2',
      version: 2,
    });
    const done = aJob({ jobId: id(3), status: 'DONE', runnerId: 'runner-a', handoffCode: '4822', updatedAt: minute(1) });
    const offeredOn = aJob({ jobId: id(4), dropExact: 'Room 4' });
    const others = aJob({ jobId: id(5), dropExact: 'Room 5' });
    for (const stored of [posted, running, done, offeredOn, others]) await kit.store.createJob(stored);
    const offer = anOffer({ jobId: id(4), runnerId: 'runner-a' });
    await kit.store.createOffer(offer);
    await kit.store.createOffer(anOffer({ jobId: id(4), runnerId: 'runner-b' }));

    const res = await kit.send('runnerA', 'GET', '/v1/jobs/mine');
    expect(res.status).toBe(200);
    const { handoffCode: _code, ...runningShown } = running.job;
    const { handoffCode: _code2, ...doneShown } = done.job;
    const { dropExact: _exact, ...offeredShown } = offeredOn.job;
    expect(res.body).toEqual({
      posted: [posted.job],
      running: [runningShown, doneShown],
      offered: [{ job: offeredShown, offer }],
    });
    expect(MineResponse.safeParse(res.body).success).toBe(true);
  });

  it('shows the poster the handoff code of a job that someone runs', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob({ status: 'ASSIGNED', runnerId: 'runner-a', handoffCode: '4821', version: 2 }));
    const mine = MineResponse.parse((await kit.send('poster', 'GET', '/v1/jobs/mine')).body);
    expect(mine.posted[0]?.handoffCode).toBe('4821');
  });

  it('counts, per open posted job, the offers that wait for the poster, and leaves out the ones that wait for a runner', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob({ jobId: id(1) }));
    await kit.store.createJob(aJob({ jobId: id(2) }));
    await kit.store.createOffer(anOffer({ jobId: id(1), runnerId: 'runner-a' }));
    await kit.store.createOffer(anOffer({ jobId: id(1), runnerId: 'runner-b' }));
    // The poster countered, so this one waits for the runner.
    await kit.store.createOffer(anOffer({ jobId: id(2), runnerId: 'runner-a', lastProposedBy: 'POSTER', round: 2 }));
    const res = await kit.send('poster', 'GET', '/v1/jobs/mine');
    expect(res.status).toBe(200);
    expect(MineResponse.parse(res.body).waiting).toEqual({ [id(1)]: 2 });
  });

  it('sends no waiting counts when no offer waits for the poster', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob({ jobId: id(1) }));
    await kit.store.createJob(aJob({ jobId: id(2), status: 'ASSIGNED', runnerId: 'runner-a', handoffCode: '4821', version: 2 }));
    await kit.store.createOffer(anOffer({ jobId: id(2), runnerId: 'runner-b' }));
    const res = await kit.send('poster', 'GET', '/v1/jobs/mine');
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('waiting');
  });

  it('leaves out a job that is not on the board of the caller', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob({ posterId: 'outsider-1' }));
    await kit.store.createJob(aJob({ jobId: id(2), campus: 'open', posterId: 'outsider-1' }));
    const mine = MineResponse.parse((await kit.send('outsider', 'GET', '/v1/jobs/mine')).body);
    expect(mine.posted.map((job) => job.jobId)).toEqual([id(2)]);
  });
});

describe('GET /v1/jobs/{jobId}', () => {
  const early = anOffer({ runnerId: 'runner-b', runnerName: 'Chitra', createdAt: minute(1) });
  const late = anOffer({ runnerId: 'runner-a', createdAt: minute(2) });

  async function seeded(over: Parameters<typeof aJob>[0] = {}) {
    const kit = buildKit();
    const stored = aJob({ dropExact: 'Room 12', ...over });
    await kit.store.createJob(aJob({ dropExact: 'Room 12' }));
    await kit.store.createOffer(late);
    await kit.store.createOffer(early);
    if (over.version !== undefined) await kit.store.writeJob(stored, 1);
    return { kit, job: stored.job };
  }

  it('shows the poster the whole job and every offer, oldest first', async () => {
    const { kit, job } = await seeded();
    const res = await kit.send('poster', 'GET', `/v1/jobs/${JOB_ID}`);
    expect(res).toEqual({ status: 200, body: { job, offers: [early, late] } });
  });

  it('shows a runner only their own offer, and no exact drop-off place', async () => {
    const { kit, job } = await seeded();
    const { dropExact: _hidden, ...shown } = job;
    const res = await kit.send('runnerA', 'GET', `/v1/jobs/${JOB_ID}`);
    expect(res).toEqual({ status: 200, body: { job: shown, offers: [late] } });
  });

  it('shows anyone else on the board an empty list of offers, with the key present', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob({ dropExact: 'Room 12' }));
    await kit.store.createOffer(early);
    const res = await kit.send('runnerA', 'GET', `/v1/jobs/${JOB_ID}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('offers', []);
    expect(JobDetailResponse.parse(res.body).job).not.toHaveProperty('dropExact');
  });

  it('shows the runner who holds the job the exact drop-off place and not the code', async () => {
    const { kit, job } = await seeded({
      status: 'ASSIGNED',
      runnerId: 'runner-a',
      runnerName: 'Bala',
      agreedPrice: 25,
      handoffCode: '4821',
      version: 2,
    });
    const { handoffCode: _hidden, ...shown } = job;
    expect((await kit.send('runnerA', 'GET', `/v1/jobs/${JOB_ID}`)).body).toEqual({ job: shown, offers: [late] });
    expect((await kit.send('poster', 'GET', `/v1/jobs/${JOB_ID}`)).body).toEqual({ job, offers: [early, late] });
    const other = await kit.send('runnerB', 'GET', `/v1/jobs/${JOB_ID}`);
    expect(text(other.body)).not.toMatch(/handoffCode|4821|dropExact|Room 12/);
  });

  it.each([
    ['a job that does not exist', `/v1/jobs/${id(9)}`],
    ['an id that is no ULID', '/v1/jobs/nothing-here'],
  ])('answers 404 NOT_FOUND to %s', async (_what, path) => {
    const kit = buildKit();
    await kit.store.createJob(aJob());
    const res = await kit.send('poster', 'GET', path);
    expect(res.status).toBe(404);
    expect(errorOf(res)).toEqual({ code: 'NOT_FOUND', message: "We couldn't find that.", requestId: 'req-123' });
  });

  it('answers 404 NOT_FOUND to a person of another board, the same as for a job that does not exist', async () => {
    const kit = buildKit();
    await kit.store.createJob(aJob());
    const res = await kit.send('outsider', 'GET', `/v1/jobs/${JOB_ID}`);
    const missing = await kit.send('outsider', 'GET', `/v1/jobs/${id(9)}`);
    expect(res.status).toBe(404);
    expect(res).toEqual(missing);
  });
});

// The bodies that `scripts/smoke.mjs` sends in steps 3, 4 and 5, and the fields its verdicts read.
describe('the smoke steps 3, 4 and 5', () => {
  const smokeDraft = (title: string, details = '') => ({
    kind: 'FETCH',
    title,
    details,
    pickup: 'Campus parlour',
    dropArea: 'BH-3',
    dropExact: 'Room 214',
    listedPrice: 20,
    deadline: '2026-12-20T06:20:00.000Z',
  });
  const PLACE_KEY = /"(lat|lon|distanceKm)"/;

  it('3: the post answers 201 with every field as sent, OPEN, version 1, and no place', async () => {
    const kit = buildKit();
    const sent = smokeDraft('Smoke milk run');
    const res = await kit.send('poster', 'POST', '/v1/jobs', { body: sent });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      job: {
        ...sent,
        jobId: jobIdAt(1),
        campus: 'college.ac.in',
        status: 'OPEN',
        posterId: 'poster-1',
        posterName: 'Asha',
        version: 1,
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      },
    });
    expect(text(res.body)).not.toMatch(PLACE_KEY);
  });

  it('4: the refused post answers 422 with a message and a request id, and the draft is in no feed and no "mine"', async () => {
    const kit = buildKit();
    const marker = 'Smoke marker 7d3c';
    const res = await kit.send('poster', 'POST', '/v1/jobs', {
      body: smokeDraft('mark my attendance in the 9 am class', marker),
    });
    expect(res.status).toBe(422);
    expect(errorOf(res)).toMatchObject({ code: 'ITEM_BLOCKED', message: expect.any(String), requestId: 'req-123' });
    const feed = await kit.send('poster', 'GET', '/v1/jobs');
    const mine = await kit.send('poster', 'GET', '/v1/jobs/mine');
    expect(feed.status).toBe(200);
    expect(mine.status).toBe(200);
    expect(MineResponse.parse(mine.body).posted).toEqual([]);
    expect(text([feed.body, mine.body])).not.toContain(marker);
  });

  it('5: runner 1 finds the job in the feed, OPEN, every field as sent, with no dropExact, no code and no place', async () => {
    const kit = buildKit();
    const sent = smokeDraft('Smoke milk run');
    const { job } = JobResponse.parse((await kit.send('poster', 'POST', '/v1/jobs', { body: sent })).body);
    const feed = await kit.send('runnerA', 'GET', '/v1/jobs');
    expect(feed.status).toBe(200);
    const { dropExact: _hidden, ...asSent } = sent;
    expect(feedOf(feed).jobs).toEqual([
      {
        ...asSent,
        jobId: job.jobId,
        campus: 'college.ac.in',
        status: 'OPEN',
        posterId: 'poster-1',
        posterName: 'Asha',
        version: 1,
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      },
    ]);
    expect(text(feed.body)).not.toMatch(/dropExact|handoffCode|Room 214/);
    expect(text(feed.body)).not.toMatch(PLACE_KEY);
  });
});
