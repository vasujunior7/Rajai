import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const second = { ...open, jobId: '01JFJ0B8ZX6Y4T9W3V2N1M0KQB', title: 'Lend a controller', listedPrice: 0 };
const page = (jobs: unknown[], nextCursor: string | null = null) => async () => json(200, { jobs, nextCursor });
const urlOf = (fetch: ReturnType<typeof vi.fn<typeof globalThis.fetch>>, call: number) => new URL(String(fetch.mock.calls[call]![0]));

describe('the board that stays fresh', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('hides a job whose deadline has passed, and does not count it', async () => {
    const gone = { ...second, deadline: new Date(Date.now() - 60_000).toISOString() };
    renderScreen(<Feed />, page([open, gone]));

    expect(await screen.findByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /controller/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('1 on the board');
  });

  it('hides a job at its deadline between two reads', async () => {
    const closing = { ...second, deadline: new Date(Date.now() + 1500).toISOString() };
    const fetch = vi.fn<typeof globalThis.fetch>(page([open, closing]));
    renderScreen(<Feed />, fetch);

    expect(await screen.findByRole('link', { name: /controller/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('link', { name: /controller/ })).not.toBeInTheDocument(), { timeout: 3500 });
    expect(screen.getByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reads again after four seconds without the loading state, keeps the cards when a read fails and says so in one line', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(page([open]))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementation(page([open, second]));
    renderScreen(<Feed />, fetch);
    expect(await screen.findByRole('link', { name: /milk/ })).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(await screen.findByText("Couldn't refresh the board. Trying again in a few seconds.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Loading jobs')).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(await screen.findByRole('link', { name: /controller/ })).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't refresh the board/)).not.toBeInTheDocument();
    expect(screen.queryByText('Loading jobs')).not.toBeInTheDocument();
  });

  it('loads the next page under the list when the answer has a cursor', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
      new URL(String(input)).searchParams.get('cursor') === 'bmV4dA' ? json(200, { jobs: [second], nextCursor: null }) : json(200, { jobs: [open], nextCursor: 'bmV4dA' }),
    );
    renderScreen(<Feed />, fetch);
    expect(await screen.findByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /controller/ })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Show more jobs' }));

    expect(await screen.findByRole('link', { name: /controller/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /milk/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show more jobs' })).not.toBeInTheDocument());
  });

  it('shows no button for more jobs when the answer has no cursor', async () => {
    renderScreen(<Feed />, page([open]));
    expect(await screen.findByRole('link', { name: /milk/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more jobs' })).not.toBeInTheDocument();
  });

  it('sends the place that is kept, and shows the distance of each card', async () => {
    localStorage.setItem('rajai.place.sub-ravi', JSON.stringify({ choice: 'yes', lat: 28.61, lon: 77.21 }));
    const fetch = vi.fn<typeof globalThis.fetch>(page([{ ...open, distanceKm: 0.4 }, { ...second, distanceKm: 1.2 }]));
    renderScreen(<Feed />, fetch);

    expect(await screen.findByRole('link', { name: /milk/ })).toHaveTextContent('0.4 km away');
    expect(screen.getByRole('link', { name: /controller/ })).toHaveTextContent('1.2 km away');
    expect(urlOf(fetch, 0).searchParams.get('lat')).toBe('28.61');
    expect(urlOf(fetch, 0).searchParams.get('lon')).toBe('77.21');
    expect(screen.queryByRole('button', { name: 'Use my place' })).not.toBeInTheDocument();
  });

  it('sends no place when the person said no, and no card shows a distance', async () => {
    localStorage.setItem('rajai.place.sub-ravi', JSON.stringify({ choice: 'no' }));
    const fetch = vi.fn<typeof globalThis.fetch>(page([open, second]));
    renderScreen(<Feed />, fetch);

    expect(await screen.findByRole('link', { name: /milk/ })).not.toHaveTextContent('km away');
    expect(screen.getByRole('link', { name: /controller/ })).not.toHaveTextContent('km away');
    expect(urlOf(fetch, 0).search).toBe('');
    expect(screen.queryByRole('button', { name: 'Use my place' })).not.toBeInTheDocument();
  });
});
