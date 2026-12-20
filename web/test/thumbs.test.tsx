import type { Job, Offer } from '@oddjobs/contracts';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Record, recordLabel, recordText } from '../src/components/Record';
import { DoneView } from '../src/job/active/Closed';
import { OpenJob } from '../src/job/OpenJob';
import { job, json, offer } from './fixtures';
import { renderScreen } from './render';

// The screen is signed in as Ravi (`sub-ravi`). Asha posted the job of the fixtures.
const done: Job = { ...job, status: 'DONE', runnerId: 'sub-ravi', runnerName: 'Ravi', agreedPrice: 35, version: 4 };
const later = new Date(Date.now() + 42 * 60_000).toISOString();

describe('a record', () => {
  it('reads as thumbs, and in words for a screen reader', () => {
    expect(recordText({ up: 12, down: 0 })).toBe('👍 12');
    expect(recordText({ up: 12, down: 1 })).toBe('👍 12 · 👎 1');
    expect(recordLabel('Bala', { up: 12, down: 1 })).toBe('Bala: 12 thumbs up, 1 thumbs down');
  });

  it('says "New here" for a person with no thumbs, never a bad record', () => {
    renderScreen(<Record name="Bala" />, vi.fn());
    expect(screen.getByText('New here')).toBeInTheDocument();
  });
});

describe('a thumb after a job', () => {
  it('asks the runner about the poster, sends the thumb and thanks them', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(json(200, { job: { ...done, runnerThumb: 'UP', version: 5 } }));
    renderScreen(<DoneView job={done} role="runner" />, fetch);

    expect(screen.getByText('How was it with Asha?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Thumbs up' }));

    const [url, init] = fetch.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe(`/v1/jobs/${job.jobId}/rate`);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ thumb: 'UP' });
    expect(await screen.findByRole('status')).toHaveTextContent('You gave Asha a 👍. Thanks!');
    expect(screen.queryByRole('button', { name: 'Thumbs up' })).not.toBeInTheDocument();
  });

  it('shows a thumb already given, and asks nothing', () => {
    renderScreen(<DoneView job={{ ...done, posterThumb: 'DOWN' }} role="poster" />, vi.fn());
    expect(screen.getByRole('status')).toHaveTextContent('You gave Ravi a 👎.');
    expect(screen.queryByRole('button', { name: 'Thumbs down' })).not.toBeInTheDocument();
  });

  it('keeps the buttons and says why when the thumb did not go through', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      json(409, { error: { code: 'BAD_STATE', message: 'This job has moved on.', requestId: 'r-1', current: { status: 'DONE', version: 5 } } }),
    );
    renderScreen(<DoneView job={done} role="poster" />, fetch);
    await userEvent.click(screen.getByRole('button', { name: 'Thumbs down' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thumbs down' })).toBeEnabled();
  });
});

describe('records on a job page', () => {
  const open: Job = { ...job, deadline: later, posterId: 'sub-ravi', posterName: 'Ravi' };
  const fromMeera: Offer = { ...offer, runnerId: 'sub-meera', runnerName: 'Meera' };
  const fromSam: Offer = { ...offer, runnerId: 'sub-sam', runnerName: 'Sam' };

  it("shows the poster each runner's record beside their offer, and New here for a runner with none", () => {
    renderScreen(
      <OpenJob job={open} offers={[fromMeera, fromSam]} records={{ 'sub-meera': { up: 7, down: 1 } }} refresh={vi.fn()} say={vi.fn()} />,
      vi.fn(),
    );
    expect(screen.getByRole('region', { name: "Meera's offer" })).toHaveTextContent('👍 7 · 👎 1');
    expect(screen.getByRole('region', { name: "Sam's offer" })).toHaveTextContent('New here');
  });

  it("shows a runner the poster's record beside their name", () => {
    renderScreen(<OpenJob job={{ ...job, deadline: later }} offers={[]} records={{ 'sub-asha': { up: 4, down: 0 } }} refresh={vi.fn()} say={vi.fn()} />, vi.fn());
    expect(screen.getByLabelText('Asha: 4 thumbs up')).toHaveTextContent('👍 4');
  });
});
