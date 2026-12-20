import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { Link, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BoardRoute as Feed } from '../src/routes/Feed';
import { Component as Post } from '../src/routes/Post';
import { job, json } from './fixtures';
import { renderScreen } from './render';

const reading = { tempC: 7.6, condition: 'Fog', coldTip: 10, at: new Date().toISOString() };
const open = { ...job, deadline: new Date(Date.now() + 15 * 60_000).toISOString() };
const callsTo = (send: ReturnType<typeof vi.fn<typeof fetch>>, pathname: string) =>
  send.mock.calls.map(([url]) => new URL(String(url))).filter((url) => url.pathname === pathname);

function transport(response: () => Response | Promise<Response>) {
  return vi.fn<typeof fetch>(async (url) =>
    new URL(String(url)).pathname === '/v1/assist/weather' ? response() : json(200, { jobs: [open], nextCursor: null }),
  );
}

function refuse(status: number, code: string) {
  return json(status, { error: { code, message: 'Weather failed.', requestId: 'weather-test' } });
}

function openBoardAndPost(send: typeof fetch) {
  renderScreen(
    <>
      <Link to="/">Go to board</Link>
      <Link to="/post">Go to post</Link>
      <Routes>
        <Route path="/" element={<Feed />} />
        <Route path="/post" element={<Post />} />
      </Routes>
    </>,
    send,
  );
}

describe('winter on the board and post form', () => {
  beforeEach(() => {
    localStorage.setItem('rajai.place.sub-ravi', JSON.stringify({ choice: 'no' }));
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows whole degrees and the cold tip and sends the same rough place as the board', async () => {
    localStorage.setItem('rajai.place.sub-ravi', JSON.stringify({ choice: 'yes', lat: 28.6139, lon: 77.209 }));
    const send = transport(() => json(200, reading));
    renderScreen(<Feed />, send);

    expect(await screen.findByText('8 °C')).toBeVisible();
    expect(screen.getByText('Fog')).toBeVisible();
    expect(screen.getByText(/₹10 extra for runners/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Weather data by Open-Meteo.com' })).toHaveAttribute('href', 'https://open-meteo.com/');
    expect(callsTo(send, '/v1/assist/weather')[0]?.search).toBe('?lat=28.61&lon=77.21');
    expect(callsTo(send, '/v1/jobs')[0]?.search).toBe('?lat=28.61&lon=77.21');
  });

  it.each([
    [400, 'VALIDATION_FAILED'],
    [500, 'INTERNAL'],
  ])('keeps the board visible and hides the strip on %s %s', async (status, code) => {
    const send = transport(() => refuse(status, code));
    renderScreen(<Feed />, send);
    expect(await screen.findByRole('link', { name: /milk/i })).toBeVisible();
    await waitFor(() => expect(callsTo(send, '/v1/assist/weather')).toHaveLength(1));
    expect(callsTo(send, '/v1/assist/weather')[0]?.search).toBe('');
    expect(screen.queryByRole('link', { name: 'Weather data by Open-Meteo.com' })).not.toBeInTheDocument();
    expect(screen.queryByText('Weather is unavailable right now.')).not.toBeInTheDocument();
  });

  it('shows one quiet line on 503 UPSTREAM_DOWN', async () => {
    renderScreen(<Feed />, transport(() => refuse(503, 'UPSTREAM_DOWN')));
    expect(await screen.findByText('Weather is unavailable right now.')).toBeVisible();
    expect(await screen.findByRole('link', { name: /milk/i })).toBeVisible();
  });

  it('reads weather once during many board polls, and refreshes at ten minutes', async () => {
    vi.useFakeTimers();
    const send = transport(() => json(200, reading));
    renderScreen(<Feed />, send);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(callsTo(send, '/v1/jobs').length).toBeGreaterThan(4);
    expect(callsTo(send, '/v1/assist/weather')).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(580_000));
    expect(callsTo(send, '/v1/assist/weather')).toHaveLength(2);
  });

  it('offers ten rupees once on a cold reading and caps a price near 500', async () => {
    const send = transport(() => json(200, reading));
    openBoardAndPost(send);
    expect(await screen.findByText('8 °C')).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: 'Go to post' }));

    const price = screen.getByLabelText('What will you pay?');
    fireEvent.change(price, { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add ₹10' }));
    expect(price).toHaveValue('30');
    expect(screen.queryByRole('button', { name: 'Add ₹10' })).not.toBeInTheDocument();
    expect(screen.getByText('₹10 added for the runner.')).toBeVisible();
    fireEvent.change(price, { target: { value: '25' } });
    expect(screen.queryByText('₹10 added for the runner.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add ₹10' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Go to board' }));
    expect(await screen.findByText('8 °C')).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: 'Go to post' }));
    const nextPrice = screen.getByLabelText('What will you pay?');
    fireEvent.change(nextPrice, { target: { value: '495' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add ₹5' }));
    expect(nextPrice).toHaveValue('500');
    expect(callsTo(send, '/v1/assist/weather')).toHaveLength(1);
  });

  it('shows no cold offer on a mild reading', async () => {
    openBoardAndPost(transport(() => json(200, { ...reading, tempC: 16, condition: 'Clear', coldTip: 0 })));
    expect(await screen.findByText('16 °C')).toBeVisible();
    expect(screen.queryByText(/extra for runners/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Go to post' }));
    expect(screen.queryByRole('button', { name: /Add ₹/ })).not.toBeInTheDocument();
  });
});
