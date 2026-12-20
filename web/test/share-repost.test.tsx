import type { Job } from '@oddjobs/contracts';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { createClient } from '../src/api/client';
import { AppProvider } from '../src/app/context';
import { CancelledView, DoneView } from '../src/job/active/Closed';
import { ShareJob, shareText, whatsappLink } from '../src/job/open/ShareJob';
import { readRepost, repostOf } from '../src/post/check';
import { Component as Post } from '../src/routes/Post';
import { job, json } from './fixtures';
import { renderScreen } from './render';

const withDoor: Job = { ...job, dropExact: 'Room 214, second floor' };
const done: Job = { ...withDoor, status: 'DONE', runnerId: 'sub-ravi', runnerName: 'Ravi', agreedPrice: 35, version: 4 };
const noFetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => json(500, {}));

afterEach(() => {
  vi.unstubAllGlobals();
  // jsdom has no share sheet; a test that adds one takes it away again.
  delete (navigator as { share?: unknown }).share;
});

describe('share a job', () => {
  it('writes what the board shows, and never the exact door', () => {
    const text = shareText(withDoor);
    expect(text).toBe('₹40 · Bring a litre of milk from the parlour · Campus parlour to BH-3. Claim it on Rajai:');
    expect(text).not.toContain('Room 214');
    expect(whatsappLink(text, 'https://rajai.example/jobs/X')).toBe(
      `https://wa.me/?text=${encodeURIComponent(`${text} https://rajai.example/jobs/X`)}`,
    );
  });

  it('opens WhatsApp with the text and the link of the job when the browser has no share sheet', () => {
    renderScreen(<ShareJob job={withDoor} />, noFetch);
    const link = screen.getByRole('link', { name: 'Share on WhatsApp' });
    const href = decodeURIComponent(link.getAttribute('href')!);
    expect(href).toContain('https://wa.me/?text=₹40 · Bring a litre of milk');
    expect(href).toContain(`/jobs/${job.jobId}`);
    expect(href).not.toContain('Room 214');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it("opens the phone's share sheet when there is one, and a closed sheet shows no error", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('closed', 'AbortError'));
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    renderScreen(<ShareJob job={withDoor} />, noFetch);

    await userEvent.click(screen.getByRole('button', { name: 'Share this job' }));
    expect(share).toHaveBeenCalledTimes(1);
    const [data] = share.mock.calls[0]!;
    expect(data.text).toBe(shareText(withDoor));
    expect(data.url).toMatch(new RegExp(`/jobs/${job.jobId}$`));
    expect(JSON.stringify(data)).not.toContain('Room 214');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('post again', () => {
  it('carries the errand of a job, its door included, and no deadline or place', () => {
    expect(repostOf(withDoor)).toEqual({
      kind: 'FETCH',
      title: 'Bring a litre of milk from the parlour',
      details: 'Toned, the blue packet.',
      pickup: 'Campus parlour',
      dropArea: 'BH-3',
      dropExact: 'Room 214, second floor',
      price: '40',
    });
  });

  it('reads a repost back only when the state has its shape', () => {
    expect(readRepost({ repost: repostOf(withDoor) })).toEqual(repostOf(withDoor));
    expect(readRepost(undefined)).toBeUndefined();
    expect(readRepost(null)).toBeUndefined();
    expect(readRepost({ repost: { ...repostOf(withDoor), kind: 'SMUGGLE' } })).toBeUndefined();
    expect(readRepost({ repost: { ...repostOf(withDoor), price: 40 } })).toBeUndefined();
  });

  it('offers the poster of a done job to post it again, and not the runner', () => {
    const { unmount } = renderScreen(<DoneView job={done} role="poster" />, noFetch);
    expect(screen.getByRole('link', { name: 'Post again' })).toHaveAttribute('href', '/post');
    unmount();
    renderScreen(<DoneView job={done} role="runner" />, noFetch);
    expect(screen.queryByRole('link', { name: 'Post again' })).not.toBeInTheDocument();
  });

  it('offers the poster of a cancelled job to post it again, and nobody else', () => {
    const cancelled: Job = { ...withDoor, status: 'CANCELLED', version: 2 };
    const { unmount } = renderScreen(<CancelledView job={cancelled} role="poster" />, noFetch);
    expect(screen.getByRole('link', { name: 'Post again' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the board' })).toBeInTheDocument();
    unmount();
    renderScreen(<CancelledView job={cancelled} role="other" />, noFetch);
    expect(screen.queryByRole('link', { name: 'Post again' })).not.toBeInTheDocument();
  });

  it('opens the post form filled with the errand, from the button on a done job', async () => {
    const client = createClient({ baseUrl: 'https://api.example.test', getToken: async () => 'h.ravi.s', log: () => {}, fetch: noFetch });
    const router = createMemoryRouter(
      [
        { path: '/jobs/:id', element: <DoneView job={done} role="poster" /> },
        { path: '/post', element: <Post /> },
      ],
      { initialEntries: [`/jobs/${job.jobId}`] },
    );
    render(
      <AppProvider value={{ client, viewer: { sub: 'sub-asha', name: 'Asha' }, signOut: async () => {} }}>
        <RouterProvider router={router} />
      </AppProvider>,
    );

    await userEvent.click(screen.getByRole('link', { name: 'Post again' }));
    expect(await screen.findByLabelText('What do you need?')).toHaveValue('Bring a litre of milk from the parlour');
    expect(screen.getByLabelText('Where from?')).toHaveValue('Campus parlour');
    expect(screen.getByLabelText('Where to?')).toHaveValue('BH-3');
    expect(screen.getByLabelText('What will you pay?')).toHaveValue('40');
    expect(noFetch).not.toHaveBeenCalledWith(expect.stringContaining('/v1/jobs'), expect.objectContaining({ method: 'POST' }));
  });
});
