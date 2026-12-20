import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Component as Feed } from '../src/routes/Feed';
import { job, json } from './fixtures';
import { renderScreen } from './render';

const later = new Date(Date.now() + 42 * 60_000 + 30_000).toISOString();
const open = { ...job, deadline: later };

describe('the feed', () => {
  it('lists the jobs that the client returns, each as a card that opens its job page', async () => {
    renderScreen(<Feed />, async () =>
      json(200, { jobs: [open, { ...open, jobId: '01JFJ0B8ZX6Y4T9W3V2N1M0KQB', title: 'Lend a controller', listedPrice: 0, distanceKm: 1.2 }], nextCursor: null }),
    );

    const card = await screen.findByRole('link', { name: /Bring a litre of milk from the parlour/ });
    expect(card).toHaveAttribute('href', `/jobs/${job.jobId}`);
    expect(card).toHaveTextContent('₹40');
    expect(card).toHaveTextContent('From Campus parlour');
    expect(card).toHaveTextContent('To BH-3');
    expect(card).toHaveTextContent('42 min left');
    expect(card).not.toHaveTextContent('km away');
    const near = screen.getByRole('link', { name: /Lend a controller/ });
    expect(near).toHaveTextContent('Free');
    expect(near).toHaveTextContent('1.2 km away');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the error banner, and no crash, when the answer breaks the schema', async () => {
    renderScreen(<Feed />, async () => json(200, { jobs: [{ ...open, listedPrice: 'forty' }], nextCursor: null }));

    expect(await screen.findByRole('alert')).toHaveTextContent("We got an answer this page can't read. Try again.");
    expect(screen.queryByRole('link', { name: /milk/ })).not.toBeInTheDocument();
  });

  it('asks again when the person presses the retry of the banner', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(json(200, { jobs: [open], nextCursor: null }));
    renderScreen(<Feed />, fetch);

    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach Rajai");
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says so, and offers to post, when the board has no job', async () => {
    renderScreen(<Feed />, async () => json(200, { jobs: [], nextCursor: null }));

    expect(await screen.findByRole('heading', { name: 'The board is clear' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Post a job' })).toHaveAttribute('href', '/post');
  });

  it('names the loading state for a screen reader while the answer is on its way', () => {
    renderScreen(<Feed />, () => new Promise<Response>(() => {}));
    expect(screen.getByRole('status')).toHaveTextContent('Loading jobs');
  });
});
