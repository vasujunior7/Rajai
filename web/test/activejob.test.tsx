import { ERRORS, type ErrorCode, type Job } from '@oddjobs/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Component as JobPage } from '../src/routes/Job';
import { job, json } from './fixtures';
import { renderScreen } from './render';

// The screen is signed in as Ravi. Asha posted `job`.
const assigned: Job = { ...job, status: 'ASSIGNED', runnerId: 'sub-ravi', runnerName: 'Ravi', agreedPrice: 35, dropExact: 'Room 108', version: 2 };
const pickedUp: Job = { ...assigned, status: 'PICKED_UP', version: 3 };
const done: Job = { ...pickedUp, status: 'DONE', version: 4 };
/** A job that Ravi posted and Meera runs, as the API shows it to its poster. */
const posted: Job = { ...job, posterId: 'sub-ravi', posterName: 'Ravi', status: 'ASSIGNED', runnerId: 'sub-meera', runnerName: 'Meera Nair', agreedPrice: 35, handoffCode: '4821', dropExact: 'Room 118', version: 2 };
/** A job between Asha and Meera, as the API shows it to Ravi. */
const theirs: Job = { ...job, status: 'ASSIGNED', runnerId: 'sub-meera', runnerName: 'Meera Nair', agreedPrice: 35, version: 2 };

const refuse = (code: ErrorCode, current?: Record<string, unknown>) =>
  json(ERRORS[code].status, { error: { code, message: ERRORS[code].message, requestId: 'r-1', ...(current ? { current } : {}) } });

/** An API that holds one job. A move answers with the job it returns, which the next read then shows, or with a refusal. */
function server(start: Job) {
  let current = start;
  const moves = new Map<string, (body: unknown) => Job | Response>();
  const calls: string[] = [];
  const bodies: unknown[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const { pathname } = new URL(String(input));
    if (init?.method !== 'POST') {
      calls.push('GET');
      return json(200, { job: current, offers: [] });
    }
    const move = pathname.split('/').at(-1)!;
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push(move);
    bodies.push(body);
    const answer = moves.get(move)?.(body) ?? refuse('INTERNAL');
    if (answer instanceof Response) return answer;
    current = answer;
    return json(200, { job: answer });
  };
  return {
    fetch,
    calls,
    bodies,
    on(move: string, answer: (body: unknown) => Job | Response) {
      moves.set(move, answer);
    },
    become(next: Job) {
      current = next;
    },
  };
}

const show = (fetch: typeof globalThis.fetch) => renderScreen(<JobPage />, fetch, `/jobs/${job.jobId}`, '/jobs/:id');
const pad = () => screen.findByRole('textbox', { name: '4-digit code' });
const main = () => screen.getByRole('main');

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('the code pad', () => {
  it('sends the code on the fourth digit, and a wrong code clears the pad and says how many tries are left', async () => {
    const api = server(pickedUp);
    api.on('handoff', () => refuse('BAD_CODE', { triesLeft: 3 }));
    show(api.fetch);

    await userEvent.type(await pad(), '1234');

    expect(await screen.findByText('That code is wrong. 3 tries left.')).toBeInTheDocument();
    expect(api.bodies).toEqual([{ code: '1234' }]);
    expect(await pad()).toHaveValue('');
    expect(await pad()).toBeEnabled();
  });

  it('says "1 try left" before the last try', async () => {
    const api = server(pickedUp);
    api.on('handoff', () => refuse('BAD_CODE', { triesLeft: 1 }));
    show(api.fetch);

    await userEvent.type(await pad(), '1234');

    expect(await screen.findByText('That code is wrong. 1 try left.')).toBeInTheDocument();
  });

  it('shows the locked sentence for a locked code, takes no more digits, and says what the two people can do', async () => {
    const api = server(assigned);
    api.on('handoff', () => refuse('CODE_LOCKED'));
    show(api.fetch);

    await userEvent.type(await pad(), '1234');

    expect(await screen.findByText('Too many wrong codes. The code is locked.')).toBeInTheDocument();
    expect(await pad()).toBeDisabled();
    await userEvent.type(await pad(), '5678');
    expect(await pad()).toHaveValue('');
    expect(api.calls.filter((call) => call === 'handoff')).toHaveLength(1);
    expect(main()).toHaveTextContent('You can give this job back, or Asha can cancel it.');
    expect(screen.getByRole('heading', { level: 2, name: 'The code is locked' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I picked it up' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Give this job back' })).toBeEnabled();
  });

  it('locks at once when the wrong code was the last try', async () => {
    const api = server(pickedUp);
    api.on('handoff', () => refuse('BAD_CODE', { triesLeft: 0 }));
    show(api.fetch);

    await userEvent.type(await pad(), '1234');

    expect(await screen.findByText('Too many wrong codes. The code is locked.')).toBeInTheDocument();
    expect(await pad()).toBeDisabled();
    expect(screen.getByRole('heading', { level: 2, name: 'The code is locked' })).toBeInTheDocument();
    expect(main()).toHaveTextContent("This job can't be closed in the app any more. Hand it over and settle up with Asha in person.");
  });

  it('keeps the digits when the code never got an answer, and sends them again with the button', async () => {
    const api = server(pickedUp);
    let tries = 0;
    api.on('handoff', () => {
      tries += 1;
      return tries === 1 ? refuse('INTERNAL') : done;
    });
    show(api.fetch);

    await userEvent.type(await pad(), '4821');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side.');
    expect(await pad()).toHaveValue('4821');
    await userEvent.click(screen.getByRole('button', { name: 'Hand over' }));

    expect(await screen.findByRole('heading', { name: 'Done' })).toBeInTheDocument();
    expect(api.bodies).toEqual([{ code: '4821' }, { code: '4821' }]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('takes digits only', async () => {
    const api = server(pickedUp);
    show(api.fetch);

    await userEvent.type(await pad(), '4a 8-');

    expect(await pad()).toHaveValue('48');
    expect(api.calls).not.toContain('handoff');
  });
});

describe('a job with a runner', () => {
  it('shows the poster who is coming, the agreed price and the code in large type, and no code pad', async () => {
    show(server(posted).fetch);

    expect(await screen.findByRole('heading', { name: 'Meera is coming' })).toBeInTheDocument();
    expect(screen.getByLabelText('Code 4 8 2 1')).toBeInTheDocument();
    expect(main()).toHaveTextContent('Give this code at the door, only when you have your things.');
    expect(main()).toHaveTextContent('₹35');
    expect(within(main()).getByRole('list', { name: 'Where this job stands' })).toHaveTextContent('AssignedPicked upDone');
    expect(within(main()).getByText('Assigned')).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByRole('textbox', { name: '4-digit code' })).not.toBeInTheDocument();
  });

  it('tells the poster when the runner has picked it up, and offers no cancel then', async () => {
    show(server({ ...posted, status: 'PICKED_UP', version: 3 }).fetch);

    expect(await screen.findByRole('heading', { name: 'Meera picked it up' })).toBeInTheDocument();
    expect(screen.getByLabelText('Code 4 8 2 1')).toBeInTheDocument();
    expect(within(main()).getByText('Picked up')).toHaveAttribute('aria-current', 'step');
    expect(within(main()).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the runner the way and the exact door, and never a code', async () => {
    show(server(assigned).fetch);

    expect(await screen.findByRole('heading', { name: 'Pick it up for Asha' })).toBeInTheDocument();
    expect(main()).toHaveTextContent('From Campus parlour');
    expect(main()).toHaveTextContent('To BH-3');
    expect(main()).toHaveTextContent('Door Room 108');
    expect(screen.getByRole('button', { name: 'I picked it up' })).toBeEnabled();
    expect(screen.queryByLabelText(/^Code \d/)).not.toBeInTheDocument();
  });

  it('shows no door line when the job carries no exact door', async () => {
    const { dropExact: _hidden, ...bare } = assigned;
    show(server(bare).fetch);

    await screen.findByRole('heading', { name: 'Pick it up for Asha' });
    expect(main()).not.toHaveTextContent('Door');
  });

  it('gives a person who is neither the poster nor the runner one calm line, the way back, and no button', async () => {
    show(server(theirs).fetch);

    expect(await screen.findByRole('heading', { name: 'Meera is on this job' })).toBeInTheDocument();
    expect(within(main()).queryByRole('button')).not.toBeInTheDocument();
    expect(within(main()).queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Code \d/)).not.toBeInTheDocument();
    expect(within(main()).getByRole('link', { name: 'Back to the board' })).toHaveAttribute('href', '/');
  });
});

describe('the moves of a job with a runner', () => {
  it('keeps the pickup screen when an earlier open poll ends after the claim refresh', async () => {
    vi.useFakeTimers();
    try {
      const open = { ...job, deadline: new Date(Date.now() + 30 * 60_000).toISOString() };
      const latePoll = deferredResponse();
      let reads = 0;
      show(async (_input, init) => {
        if (init?.method === 'POST') return json(200, { job: assigned });
        reads += 1;
        if (reads === 2) return latePoll.promise;
        return json(200, { job: reads === 1 ? open : assigned, offers: [] });
      });
      await act(async () => {});
      expect(screen.getByRole('button', { name: 'Claim this job' })).toBeEnabled();

      await act(async () => vi.advanceTimersByTimeAsync(4000));
      expect(reads).toBe(2);
      fireEvent.click(screen.getByRole('button', { name: 'Claim this job' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Claim this job' }));
      await act(async () => {});
      expect(screen.getByRole('button', { name: 'I picked it up' })).toBeInTheDocument();

      await act(async () => latePoll.resolve(json(200, { job: open, offers: [] })));
      expect(screen.queryByRole('button', { name: 'Claim this job' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'I picked it up' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('disables every runner move while pickup is pending and enables them after a refusal', async () => {
    const pending = deferredResponse();
    const calls: string[] = [];
    show(async (input, init) => {
      if (init?.method !== 'POST') return json(200, { job: assigned, offers: [] });
      const move = new URL(String(input)).pathname.split('/').at(-1)!;
      calls.push(move);
      return move === 'pickup' ? pending.promise : refuse('INTERNAL');
    });

    const pickup = await screen.findByRole('button', { name: 'I picked it up' });
    const release = screen.getByRole('button', { name: 'Give this job back' });
    await userEvent.click(pickup);
    expect(calls).toEqual(['pickup']);
    expect(pickup).toBeDisabled();
    expect(release).toBeDisabled();
    expect(await pad()).toHaveAttribute('readonly');
    await userEvent.type(await pad(), '12');
    expect(await pad()).toHaveValue('');
    await userEvent.click(release);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => pending.resolve(refuse('INTERNAL')));
    expect(pickup).toBeEnabled();
    expect(release).toBeEnabled();
    expect(await pad()).not.toHaveAttribute('readonly');
  });

  it('keeps the code pad in focus while a code is checked, so a wrong code needs no second tap', async () => {
    const pending = deferredResponse();
    show(async (_input, init) => (init?.method === 'POST' ? pending.promise : json(200, { job: pickedUp, offers: [] })));

    await userEvent.type(await pad(), '1234');
    expect(await pad()).toHaveAttribute('readonly');
    expect(await pad()).toBeEnabled();

    await act(async () => pending.resolve(refuse('BAD_CODE', { triesLeft: 3 })));
    expect(await pad()).not.toHaveAttribute('readonly');
  });

  it('frees the runner moves once a read shows the job moved on, even when the answer of the move never comes', async () => {
    vi.useFakeTimers();
    try {
      let current: Job = assigned;
      show(async (_input, init) => {
        if (init?.method === 'POST') {
          current = pickedUp;
          return new Promise<Response>(() => {});
        }
        return json(200, { job: current, offers: [] });
      });
      await act(async () => {});
      fireEvent.click(screen.getByRole('button', { name: 'I picked it up' }));
      await act(async () => {});
      await act(async () => vi.advanceTimersByTimeAsync(4000));

      const codePad = screen.getByRole('textbox', { name: '4-digit code' });
      expect(codePad).toBeEnabled();
      expect(codePad).not.toHaveAttribute('readonly');
    } finally {
      vi.useRealTimers();
    }
  });

  it('disables pickup and the release confirmation while release is pending', async () => {
    const pending = deferredResponse();
    show(async (_input, init) =>
      init?.method === 'POST' ? pending.promise : json(200, { job: assigned, offers: [] }),
    );

    const pickup = await screen.findByRole('button', { name: 'I picked it up' });
    await userEvent.click(screen.getByRole('button', { name: 'Give this job back' }));
    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Give this job back' });
    await userEvent.click(confirm);
    expect(confirm).toBeDisabled();
    expect(pickup).toBeDisabled();

    await act(async () => pending.resolve(refuse('INTERNAL')));
  });

  it('sends the pickup, reads the job again and makes the code pad the main thing', async () => {
    const api = server(assigned);
    api.on('pickup', () => pickedUp);
    show(api.fetch);

    await userEvent.click(await screen.findByRole('button', { name: 'I picked it up' }));

    expect(await screen.findByRole('heading', { name: "Type Asha's code" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hand over' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I picked it up' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Give this job back' })).not.toBeInTheDocument();
    expect(api.calls).toEqual(['GET', 'pickup', 'GET']);
  });

  it('closes the job with the right code and ends on the done screen', async () => {
    const api = server(pickedUp);
    api.on('handoff', () => done);
    show(api.fetch);

    await userEvent.type(await pad(), '4821');

    expect(await screen.findByRole('heading', { name: 'Done' })).toBeInTheDocument();
    expect(api.bodies).toEqual([{ code: '4821' }]);
  });

  it('shows the sentence of a 409 and reads the job again, because the screen was old', async () => {
    const api = server(assigned);
    api.on('pickup', () => {
      api.become({ ...assigned, status: 'CANCELLED', version: 3 });
      return refuse('BAD_STATE', { status: 'CANCELLED', version: 3 });
    });
    show(api.fetch);

    await userEvent.click(await screen.findByRole('button', { name: 'I picked it up' }));

    expect(await screen.findByRole('heading', { name: 'This job was cancelled' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('This job has moved on. Refresh to see where it is.');
  });

  it('asks the poster before it cancels, and then says the job was cancelled', async () => {
    const api = server(posted);
    api.on('cancel', () => ({ ...posted, status: 'CANCELLED', version: 3 }));
    show(api.fetch);

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel this job' }));
    expect(api.calls).not.toContain('cancel');
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Cancel this job?' })).getByRole('button', { name: 'Cancel this job' }));

    expect(await screen.findByRole('heading', { name: 'This job was cancelled' })).toBeInTheDocument();
    expect(within(main()).getByRole('link', { name: 'Back to the board' })).toHaveAttribute('href', '/');
    expect(api.calls).toEqual(['GET', 'cancel', 'GET']);
  });

  it('asks the runner before it gives the job back, and then reads the job again', async () => {
    const api = server(assigned);
    api.on('release', () => job);
    show(api.fetch);

    await userEvent.click(await screen.findByRole('button', { name: 'Give this job back' }));
    expect(api.calls).not.toContain('release');
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Give this job back?' })).getByRole('button', { name: 'Give this job back' }));

    await waitFor(() => expect(api.calls).toEqual(['GET', 'release', 'GET']));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'I picked it up' })).not.toBeInTheDocument());
  });

  it('takes the sentence above the panel away when the person starts a new move', async () => {
    const api = server(assigned);
    let tries = 0;
    api.on('pickup', () => {
      tries += 1;
      return tries === 1 ? refuse('INTERNAL') : pickedUp;
    });
    show(api.fetch);

    await userEvent.click(await screen.findByRole('button', { name: 'I picked it up' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side.');
    await userEvent.click(screen.getByRole('button', { name: 'I picked it up' }));

    expect(await screen.findByRole('heading', { name: "Type Asha's code" })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('a job that is closed', () => {
  it('names the price on the done screen and tells the runner to collect it', async () => {
    show(server(done).fetch);

    expect(await screen.findByRole('heading', { name: 'Done' })).toBeInTheDocument();
    expect(main()).toHaveTextContent('₹35');
    expect(main()).toHaveTextContent('Collect it from Asha in cash or by UPI.');
    expect(within(main()).getByRole('link', { name: 'Back to the board' })).toHaveAttribute('href', '/');
    // The only buttons left on a done job are the two thumbs for the other person.
    expect(within(main()).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Thumbs up', 'Thumbs down']);
  });

  it('names the price on the done screen and tells the poster to pay it', async () => {
    show(server({ ...posted, status: 'DONE', version: 4 }).fetch);

    expect(await screen.findByRole('heading', { name: 'Done' })).toBeInTheDocument();
    expect(main()).toHaveTextContent('₹35');
    expect(main()).toHaveTextContent('Pay Meera in cash or by UPI.');
  });

  it('says thanks and names no payment for a job that paid nothing', async () => {
    show(server({ ...done, agreedPrice: 0 }).fetch);

    expect(await screen.findByRole('heading', { name: 'Done' })).toBeInTheDocument();
    expect(main()).toHaveTextContent('Free');
    expect(main()).toHaveTextContent('Thanks for helping Asha out.');
    expect(main()).not.toHaveTextContent('UPI');
    expect(main()).not.toHaveTextContent('cash');
  });

  it('says one calm line for a cancelled job, with the way back to the board', async () => {
    show(server({ ...assigned, status: 'CANCELLED', version: 3 }).fetch);

    expect(await screen.findByRole('heading', { name: 'This job was cancelled' })).toBeInTheDocument();
    expect(within(main()).getByRole('link', { name: 'Back to the board' })).toHaveAttribute('href', '/');
    expect(within(main()).queryByRole('button')).not.toBeInTheDocument();
  });

  it('tells a person who had no part in it that the job is done, and names no price to pay', async () => {
    show(server({ ...theirs, status: 'DONE', version: 4 }).fetch);

    expect(await screen.findByRole('heading', { name: 'This job is done' })).toBeInTheDocument();
    expect(main()).not.toHaveTextContent('UPI');
    expect(within(main()).queryByRole('button')).not.toBeInTheDocument();
  });
});
