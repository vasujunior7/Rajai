import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { JobPanelProps } from '../src/job/panel';
import { Component as JobPage } from '../src/routes/Job';
import { job, json, offer } from './fixtures';
import { renderScreen } from './render';

// The two panels are other tasks' work. Here each one shows only what the page handed it.
vi.mock('../src/job/OpenJob', () => ({
  OpenJob: ({ job, offers, refresh, say }: JobPanelProps) => (
    <div data-testid="open">
      {job.title}, {offers.length} offers
      <button
        type="button"
        onClick={() => {
          say('Someone else took this job.');
          refresh();
        }}
      >
        lose the race
      </button>
      <button type="button" onClick={() => say()}>
        start again
      </button>
    </div>
  ),
}));
vi.mock('../src/job/ActiveJob', () => ({
  ActiveJob: ({ job }: JobPanelProps) => <div data-testid="active">{job.status}</div>,
}));

const path = `/jobs/${job.jobId}`;
const show = (fetch: typeof globalThis.fetch) => renderScreen(<JobPage />, fetch, path, '/jobs/:id');

describe('the job page', () => {
  it('reads the job of the address and hands an open job, with its offers, to the open panel', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => json(200, { job, offers: [offer] }));
    show(fetch);

    expect(await screen.findByTestId('open')).toHaveTextContent('Bring a litre of milk from the parlour, 1 offers');
    expect(String(fetch.mock.calls[0]![0])).toBe(`https://api.example.test/v1/jobs/${job.jobId}`);
    expect(screen.queryByTestId('active')).not.toBeInTheDocument();
  });

  it('hands a job that left OPEN to the other panel', async () => {
    show(async () => json(200, { job: { ...job, status: 'ASSIGNED', runnerId: 'sub-ravi', runnerName: 'Ravi', agreedPrice: 40 }, offers: [] }));

    expect(await screen.findByTestId('active')).toHaveTextContent('ASSIGNED');
    expect(screen.queryByTestId('open')).not.toBeInTheDocument();
  });

  it('keeps the sentence of a lost race on screen when the job moves to the other panel, and shows no loading state for the refresh', async () => {
    const taken = { ...job, status: 'ASSIGNED', runnerId: 'sub-meera', runnerName: 'Meera', agreedPrice: 40, version: 2 };
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(async () => json(200, { job, offers: [] }))
      .mockImplementation(async () => json(200, { job: taken, offers: [] }));
    show(fetch);

    await userEvent.click(await screen.findByRole('button', { name: 'lose the race' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    expect(await screen.findByTestId('active')).toHaveTextContent('ASSIGNED');
    expect(screen.getByRole('alert')).toHaveTextContent('Someone else took this job.');
  });

  it('takes the sentence away when a panel says nothing', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => json(200, { job, offers: [] }));
    show(fetch);

    await userEvent.click(await screen.findByRole('button', { name: 'lose the race' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'start again' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the sentence of the API, and no panel, for a job that is not on the person\'s board', async () => {
    show(async () => json(404, { error: { code: 'NOT_FOUND', message: "We couldn't find that.", requestId: 'r-1' } }));

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't find that.");
    expect(screen.queryByTestId('open')).not.toBeInTheDocument();
    expect(screen.queryByTestId('active')).not.toBeInTheDocument();
  });
});
