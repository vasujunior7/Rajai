import { ERRORS, type ErrorCode, type Job, type Offer } from '@oddjobs/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { OpenJob } from '../src/job/OpenJob';
import { job, json, offer } from './fixtures';
import { renderScreen } from './render';

// The screen is rendered as Ravi (`sub-ravi`). Asha posted the job of the fixtures.
const due = new Date(Date.now() + 42 * 60_000 + 30_000).toISOString();
const open: Job = { ...job, deadline: due };
const base = `/v1/jobs/${job.jobId}`;

/** Ravi's first offer: round 1, and Asha must answer. */
const waiting: Offer = offer;
/** Asha countered: round 2, and Ravi must answer. */
const myTurn: Offer = {
  ...offer,
  price: 35,
  lastProposedBy: 'POSTER',
  round: 2,
  version: 2,
  history: [...offer.history, { by: 'POSTER', price: 35, note: 'It is two packets, not one.', at: '2026-12-20T12:07:00.000Z' }],
};

/** Ravi's own job, for the poster's side. Meera waits for his answer, and Asha has his counter to answer. */
const own: Job = { ...open, posterId: 'sub-ravi', posterName: 'Ravi' };
const fromMeera: Offer = { ...offer, runnerId: 'sub-meera', runnerName: 'Meera', version: 4 };
const toAsha: Offer = { ...myTurn, runnerId: 'sub-asha', runnerName: 'Asha' };

const refused = (code: ErrorCode) => json(ERRORS[code].status, { error: { code, message: ERRORS[code].message, requestId: 'r-1', current: { status: 'ASSIGNED', version: 2 } } });

function show(shown: Job, offers: Offer[], answer: () => Promise<Response> = async () => json(500, {})) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(answer);
  const refresh = vi.fn();
  const say = vi.fn();
  renderScreen(<OpenJob job={shown} offers={offers} refresh={refresh} say={say} />, fetch);
  const sent = (call = 0) => {
    const [url, init] = fetch.mock.calls[call]!;
    return { method: init?.method, path: new URL(String(url)).pathname, body: init?.body == null ? undefined : JSON.parse(String(init.body)) };
  };
  return { fetch, refresh, say, sent };
}

const buttons = (inside: HTMLElement = document.body) => within(inside).queryAllByRole('button').map((button) => button.textContent);
const press = (name: string | RegExp, inside: HTMLElement = document.body) => userEvent.click(within(inside).getByRole('button', { name }));
const sheet = (name: string | RegExp) => screen.getByRole('dialog', { name });

describe('an open job, for everyone', () => {
  it('shows the job: title, price, the way from pickup to drop, the kind, who posted it, the time left and the details', () => {
    show(open, []);

    expect(screen.getByRole('heading', { name: 'Bring a litre of milk from the parlour' })).toBeInTheDocument();
    const facts = screen.getByRole('article');
    expect(facts).toHaveTextContent('₹40');
    expect(facts).toHaveTextContent('From Campus parlour');
    expect(facts).toHaveTextContent('To BH-3');
    expect(facts).toHaveTextContent('Fetch');
    expect(facts).toHaveTextContent('by Asha');
    expect(facts).toHaveTextContent('42 min left');
    expect(facts).toHaveTextContent('Toned, the blue packet.');
    expect(facts).not.toHaveTextContent('km away');
  });

  it('shows the distance of a job that has one', () => {
    show({ ...open, distanceKm: 1.2 }, []);
    expect(screen.getByRole('article')).toHaveTextContent('1.2 km away');
  });
});

describe('an open job, for a runner', () => {
  it('with no offer: claim and offer, and no other button', () => {
    show(open, []);
    expect(buttons()).toEqual(['Claim this job', 'Offer a price']);
  });

  it('who offered and waits: the thread, whose turn it is, withdraw and claim, and no other button', () => {
    show(open, [waiting]);

    const thread = screen.getByRole('region', { name: 'Your offer' });
    expect(thread).toHaveTextContent('Round 1 of 6');
    expect(thread).toHaveTextContent(/You asked for\s*₹30/);
    expect(thread).toHaveTextContent('On my way back from class');
    expect(thread).toHaveTextContent('Waiting for Asha to answer.');
    expect(buttons()).toEqual(['Withdraw my offer', 'Claim this job']);
  });

  it('whose turn it is: accept with the price on the button, counter, withdraw and claim, and no other button', () => {
    show(open, [myTurn]);

    const thread = screen.getByRole('region', { name: 'Your offer' });
    expect(thread).toHaveTextContent('Round 2 of 6');
    expect(within(thread).getAllByRole('listitem')).toHaveLength(2);
    expect(thread).toHaveTextContent(/Asha asks for\s*₹35/);
    expect(thread).toHaveTextContent('Your turn to answer.');
    expect(buttons()).toEqual(['Accept ₹35', 'Counter', 'Withdraw my offer', 'Claim this job']);
  });

  it('in the sixth round: no counter, and a line that says the answer can only be accept or withdraw', () => {
    show(open, [{ ...myTurn, round: 6 }]);

    expect(screen.getByRole('region', { name: 'Your offer' })).toHaveTextContent('Round 6 of 6');
    expect(screen.getByText('Your turn. That was the last round, so you can only accept or withdraw.')).toBeInTheDocument();
    expect(buttons()).toEqual(['Accept ₹35', 'Withdraw my offer', 'Claim this job']);
  });

  it('who made the sixth proposal reads that the poster can only accept or decline', () => {
    show(open, [{ ...waiting, round: 6 }]);
    expect(screen.getByText('Waiting for Asha. That was the last round, so Asha can only accept or decline.')).toBeInTheDocument();
  });

  it.each([
    ['DECLINED', 'Asha declined this offer.'],
    ['WITHDRAWN', 'You withdrew this offer.'],
  ] as const)('whose offer is %s still reads the thread, with its end in words, and can only claim', (status, end) => {
    show(open, [{ ...myTurn, status }]);

    const thread = screen.getByRole('region', { name: 'Your offer' });
    expect(within(thread).getAllByRole('listitem')).toHaveLength(2);
    expect(thread).toHaveTextContent(end);
    expect(buttons()).toEqual(['Claim this job']);
  });

  it('on an expired job: one line that it ran out of time, and no claim and no offer', () => {
    show({ ...open, deadline: new Date(Date.now() - 60_000).toISOString() }, []);

    expect(screen.getByText('This job ran out of time.')).toBeInTheDocument();
    expect(buttons()).toEqual([]);
    expect(screen.getByRole('link', { name: 'Back to the board' })).toHaveAttribute('href', '/');
  });
});

describe('an open job, for its poster', () => {
  it('with no offer yet: a calm line that the job is on the board, and only cancel', () => {
    show(own, []);

    expect(screen.getByText(/No offers yet\. Your job is on the board/)).toBeInTheDocument();
    expect(screen.getByRole('article')).toHaveTextContent('by you');
    expect(buttons()).toEqual(['Cancel this job']);
  });

  it('one block for each offer: accept, counter and decline on the poster\'s turn, decline while waiting, and no other button', () => {
    show(own, [toAsha, fromMeera]);

    const meera = screen.getByRole('region', { name: "Meera's offer" });
    expect(meera).toHaveTextContent(/Meera asks for\s*₹30/);
    expect(meera).toHaveTextContent('Your turn to answer.');
    expect(buttons(meera)).toEqual(['Accept ₹30', 'Counter', 'Decline']);

    const asha = screen.getByRole('region', { name: "Asha's offer" });
    expect(asha).toHaveTextContent('Waiting for Asha to answer.');
    expect(buttons(asha)).toEqual(['Decline']);

    // The offer that waits for the poster comes first.
    expect(buttons()).toEqual(['Accept ₹30', 'Counter', 'Decline', 'Decline', 'Cancel this job']);
  });

  it('accepts an offer with the version on screen, then reads the job again', async () => {
    const { sent, refresh } = show(own, [fromMeera], async () => json(200, { job: { ...own, status: 'ASSIGNED', runnerId: 'sub-meera', runnerName: 'Meera', agreedPrice: 30, version: 2 }, offer: { ...fromMeera, status: 'ACCEPTED', version: 5 } }));

    await press('Accept ₹30');

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({ method: 'POST', path: `${base}/offers/sub-meera/accept`, body: { version: 4 } });
  });

  it('declines the offer of the block', async () => {
    const { sent, refresh } = show(own, [toAsha, fromMeera], async () => json(200, { offer: { ...fromMeera, status: 'DECLINED', version: 5 } }));

    await press('Decline', screen.getByRole('region', { name: "Meera's offer" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({ method: 'POST', path: `${base}/offers/sub-meera/decline`, body: undefined });
    expect(await screen.findByText('You declined this offer.')).toBeInTheDocument();
  });

  it('cancels the job behind a confirm sheet', async () => {
    const { sent, refresh, fetch } = show(own, [], async () => json(200, { job: { ...own, status: 'CANCELLED', version: 2 } }));

    await press('Cancel this job');
    expect(fetch).not.toHaveBeenCalled();
    await press('Cancel this job', sheet('Cancel this job?'));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({ method: 'POST', path: `${base}/cancel`, body: undefined });
  });
});

describe('the moves of a runner', () => {
  it('claims behind a sheet that repeats the price and the drop area, then reads the job again', async () => {
    const { sent, refresh, say, fetch } = show(open, [], async () => json(200, { job: { ...open, status: 'ASSIGNED', runnerId: 'sub-ravi', runnerName: 'Ravi', agreedPrice: 40, version: 2 } }));

    await press('Claim this job');
    const confirm = sheet('Claim this job for ₹40?');
    expect(confirm).toHaveTextContent('BH-3');
    expect(fetch).not.toHaveBeenCalled();
    await press('Claim this job', confirm);

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({ method: 'POST', path: `${base}/claim`, body: undefined });
    expect(say.mock.calls.every(([sentence]) => sentence === undefined)).toBe(true);
  });

  it('says "Someone else took this job." and reads the job again when the claim lost the race', async () => {
    const { refresh, say } = show(open, [], async () => refused('JOB_NOT_OPEN'));

    await press('Claim this job');
    expect(say).toHaveBeenLastCalledWith();
    await press('Claim this job', sheet('Claim this job for ₹40?'));

    await waitFor(() => expect(say).toHaveBeenLastCalledWith('Someone else took this job.'));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers a price with a short note, and shows the thread at once', async () => {
    const { sent, refresh } = show(open, [], async () => json(201, { offer: waiting }));

    await press('Offer a price');
    const form = sheet('Offer a price');
    await userEvent.type(within(form).getByLabelText('Your price'), '30');
    await userEvent.type(within(form).getByLabelText('Add a note'), 'On my way back from class');
    await press('Offer ₹30', form);

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({ method: 'POST', path: `${base}/offers`, body: { price: 30, note: 'On my way back from class' } });
    expect(await screen.findByRole('region', { name: 'Your offer' })).toHaveTextContent('Waiting for Asha to answer.');
    expect(buttons()).toEqual(['Withdraw my offer', 'Claim this job']);
  });

  it.each(['', '501', '12.5', 'forty'])('sends nothing for the price "%s", and says what a price is', async (typed) => {
    const { fetch } = show(open, []);

    await press('Offer a price');
    const form = sheet('Offer a price');
    if (typed !== '') await userEvent.type(within(form).getByLabelText('Your price'), typed);
    await press(/^Offer/, form);

    expect(within(form).getByLabelText('Your price')).toBeInvalid();
    expect(form).toHaveTextContent('Type a price in whole rupees, from 0 to 500.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('counters with the version of the offer on screen', async () => {
    const { sent, refresh } = show(open, [myTurn], async () => json(200, { offer: { ...myTurn, price: 32, lastProposedBy: 'RUNNER', round: 3, version: 3, history: [...myTurn.history, { by: 'RUNNER', price: 32, note: '', at: '2026-12-20T12:09:00.000Z' }] } }));

    await press('Counter');
    const form = sheet('Counter with another price');
    await userEvent.type(within(form).getByLabelText('Your price'), '32');
    await press('Counter with ₹32', form);

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({ method: 'POST', path: `${base}/offers/sub-ravi/counter`, body: { price: 32, note: '', version: 2 } });
    expect(await screen.findByText('Round 3 of 6')).toBeInTheDocument();
  });

  it('says in the counter sheet of the fifth round that this counter is the last one', async () => {
    show(open, [{ ...myTurn, round: 5 }]);

    await press('Counter');

    expect(sheet('Counter with another price')).toHaveTextContent('This is the last counter. After it, Asha can only accept or decline.');
  });

  it('accepts with the version of the offer on screen', async () => {
    const { sent, refresh } = show(open, [myTurn], async () => json(200, { job: { ...open, status: 'ASSIGNED', runnerId: 'sub-ravi', runnerName: 'Ravi', agreedPrice: 35, version: 2 }, offer: { ...myTurn, status: 'ACCEPTED', version: 3 } }));

    await press('Accept ₹35');

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({ method: 'POST', path: `${base}/offers/sub-ravi/accept`, body: { version: 2 } });
  });

  it('withdraws, and the thread stays readable with its end in words', async () => {
    const { sent, refresh } = show(open, [waiting], async () => json(200, { offer: { ...waiting, status: 'WITHDRAWN', version: 2 } }));

    await press('Withdraw my offer');

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({ method: 'POST', path: `${base}/offers/sub-ravi/withdraw`, body: undefined });
    expect(await screen.findByText('You withdrew this offer.')).toBeInTheDocument();
    expect(buttons()).toEqual(['Claim this job']);
  });

  it('keeps a working button down, and takes no second tap', async () => {
    const { fetch } = show(open, [myTurn], () => new Promise<Response>(() => {}));

    await press('Accept ₹35');
    const working = screen.getByRole('button', { name: 'Accept ₹35' });
    expect(working).toHaveAttribute('aria-busy', 'true');
    expect(working).toBeDisabled();
    await userEvent.click(working);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Counter' })).toBeDisabled();
  });
});

describe('the log', () => {
  const lines = (info: { mock: { calls: unknown[][] } }): Record<string, unknown>[] => info.mock.calls.map(([line]) => JSON.parse(String(line)));

  it('writes one line for the screen and one for each move, with the code of a refusal, and never what a person typed', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    let call = 0;
    show(open, [], async () => (call++ === 0 ? json(201, { offer: waiting }) : refused('JOB_NOT_OPEN')));

    await press('Offer a price');
    const form = sheet('Offer a price');
    await userEvent.type(within(form).getByLabelText('Your price'), '30');
    await userEvent.type(within(form).getByLabelText('Add a note'), 'On my way back from class');
    await press('Offer ₹30', form);
    await screen.findByRole('region', { name: 'Your offer' });
    await press('Claim this job');
    await press('Claim this job', sheet('Claim this job for ₹40?'));

    await waitFor(() => expect(lines(info).filter((line) => line.event === 'job.move')).toHaveLength(2));
    const written = lines(info);
    expect(written).toContainEqual({ at: expect.any(String), event: 'job.shown', jobId: job.jobId, status: 'OPEN', role: 'runner' });
    expect(written).toContainEqual({ at: expect.any(String), event: 'job.move', jobId: job.jobId, move: 'offer', outcome: 'ok' });
    expect(written).toContainEqual({ at: expect.any(String), event: 'job.move', jobId: job.jobId, move: 'claim', outcome: 'refused', status: 409, code: 'JOB_NOT_OPEN', requestId: 'r-1' });
    expect(JSON.stringify(written)).not.toMatch(/class|Asha|BH-3/);
    info.mockRestore();
  });
});

describe('a refusal', () => {
  const answerAfter = (first: Offer[], code: ErrorCode) => show(open, first, async () => refused(code));

  it.each([
    ['OFFER_EXISTS', [], async () => { await press('Offer a price'); const form = sheet('Offer a price'); await userEvent.type(within(form).getByLabelText('Your price'), '30'); await press('Offer ₹30', form); }],
    ['JOB_NOT_OPEN', [], async () => { await press('Offer a price'); const form = sheet('Offer a price'); await userEvent.type(within(form).getByLabelText('Your price'), '30'); await press('Offer ₹30', form); }],
    ['NOT_YOUR_TURN', [myTurn], () => press('Accept ₹35')],
    ['OFFER_CHANGED', [myTurn], () => press('Accept ₹35')],
    ['OFFER_CLOSED', [waiting], () => press('Withdraw my offer')],
    ['ROUND_LIMIT', [myTurn], async () => { await press('Counter'); const form = sheet('Counter with another price'); await userEvent.type(within(form).getByLabelText('Your price'), '32'); await press('Counter with ₹32', form); }],
    ['BAD_STATE', [myTurn], () => press('Accept ₹35')],
  ] as const)('with 409 %s says its sentence, closes the sheet and reads the job again', async (code, first, move) => {
    const { say, refresh } = answerAfter([...first], code);

    await move();

    await waitFor(() => expect(say).toHaveBeenLastCalledWith(ERRORS[code].message));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('that is not a 409 says its sentence and keeps the screen as it is', async () => {
    const { say, refresh } = show(open, [waiting], async () => {
      throw new TypeError('Failed to fetch');
    });

    await press('Withdraw my offer');

    await waitFor(() => expect(say).toHaveBeenLastCalledWith("Can't reach Rajai. Check your connection and try again."));
    expect(refresh).not.toHaveBeenCalled();
    expect(buttons()).toEqual(['Withdraw my offer', 'Claim this job']);
  });

  it('keeps the offer sheet open, with what the person typed, when the request never got an answer', async () => {
    const { say } = show(open, [], async () => {
      throw new TypeError('Failed to fetch');
    });

    await press('Offer a price');
    const form = sheet('Offer a price');
    await userEvent.type(within(form).getByLabelText('Your price'), '30');
    await press('Offer ₹30', form);

    expect(await within(form).findByRole('alert')).toHaveTextContent("Can't reach Rajai. Check your connection and try again.");
    expect(within(form).getByLabelText('Your price')).toHaveValue('30');
    expect(say.mock.calls.every(([sentence]) => sentence === undefined)).toBe(true);
  });
});
