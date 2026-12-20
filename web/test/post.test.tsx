import { CreateJobInput } from '@oddjobs/contracts';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePostForm } from '../src/post/usePostForm';
import { Component as Post } from '../src/routes/Post';
import { job, json } from './fixtures';
import { renderScreen } from './render';

function Address() {
  return <p data-testid="address">{useLocation().pathname}</p>;
}

const renderPost = (fetch: typeof globalThis.fetch) =>
  renderScreen(
    <>
      <Post />
      <Address />
    </>,
    fetch,
    '/post',
  );

const created = () => vi.fn<typeof globalThis.fetch>(async () => json(201, { job }));
const bodyOf = (fetch: ReturnType<typeof created>) => JSON.parse(String(fetch.mock.calls[0]![1]!.body)) as Record<string, unknown>;

async function fillTheForm() {
  await userEvent.type(screen.getByLabelText('What do you need?'), 'Bring a litre of milk from the parlour');
  await userEvent.type(screen.getByLabelText('Where from?'), 'Campus parlour');
  await userEvent.type(screen.getByLabelText('Where to?'), 'BH-3');
  await userEvent.type(screen.getByLabelText('What will you pay?'), '40');
}

const post = () => userEvent.click(screen.getByRole('button', { name: 'Post this job' }));

describe('the form that posts a job', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('sends nothing while a field is wrong, and says what to fix beside each field', async () => {
    const fetch = created();
    renderPost(fetch);
    await post();

    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByLabelText('What do you need?')).toBeInvalid();
    expect(screen.getByLabelText('What do you need?')).toHaveAccessibleDescription(/Say what you need in 3 to 80 letters\./);
    expect(screen.getByLabelText('Where from?')).toHaveAccessibleDescription(/Say where to get it in 2 to 60 letters\./);
    expect(screen.getByLabelText('Where to?')).toHaveAccessibleDescription(/Name your hostel or block in 2 to 40 letters\./);
    expect(screen.getByLabelText('What will you pay?')).toHaveAccessibleDescription(/Type a whole number of rupees from 0 to 500\./);
    expect(screen.getByLabelText('Anything else?')).toBeValid();
    expect(screen.getByLabelText('What do you need?')).toHaveFocus();
    expect(screen.getByTestId('address')).toHaveTextContent('/post');
  });

  it('takes the error of a field away as soon as the field is right', async () => {
    renderPost(created());
    await post();
    await userEvent.type(screen.getByLabelText('What do you need?'), 'Milk');

    expect(screen.getByLabelText('What do you need?')).toBeValid();
    expect(screen.getByLabelText('Where from?')).toBeInvalid();
  });

  it('refuses a price that is not whole rupees from 0 to 500', async () => {
    const fetch = created();
    renderPost(fetch);
    await fillTheForm();
    await userEvent.clear(screen.getByLabelText('What will you pay?'));
    await userEvent.type(screen.getByLabelText('What will you pay?'), '501');
    await post();

    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByLabelText('What will you pay?')).toHaveAccessibleDescription(/Type a whole number of rupees from 0 to 500\./);
    expect(screen.getByLabelText('What do you need?')).toBeValid();
  });

  it('posts what the contract wants, with the deadline counted from now, and opens the page of the new job', async () => {
    const fetch = created();
    renderPost(fetch);
    await userEvent.click(screen.getByRole('radio', { name: 'Borrow' }));
    await fillTheForm();
    await userEvent.type(screen.getByLabelText('Anything else?'), 'Toned, the blue packet.');
    await userEvent.type(screen.getByLabelText('Your exact door'), 'Room 214');
    await userEvent.click(screen.getByRole('radio', { name: '2 hours' }));
    const before = Date.now();
    await post();

    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent(`/jobs/${job.jobId}`));
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe('https://api.example.test/v1/jobs');
    expect(init!.method).toBe('POST');
    const { deadline, ...rest } = bodyOf(fetch);
    expect(rest).toEqual({
      kind: 'BORROW',
      title: 'Bring a litre of milk from the parlour',
      details: 'Toned, the blue packet.',
      pickup: 'Campus parlour',
      dropArea: 'BH-3',
      dropExact: 'Room 214',
      listedPrice: 40,
    });
    const ahead = Date.parse(String(deadline)) - before;
    expect(ahead).toBeGreaterThanOrEqual(2 * 60 * 60_000);
    expect(ahead).toBeLessThan(2 * 60 * 60_000 + 5000);
    expect(CreateJobInput.safeParse(bodyOf(fetch)).success).toBe(true);
  });

  it('leaves the exact door out when the person typed none, and posts a favour for 0', async () => {
    const fetch = created();
    renderPost(fetch);
    await fillTheForm();
    await userEvent.clear(screen.getByLabelText('What will you pay?'));
    await userEvent.type(screen.getByLabelText('What will you pay?'), '0');
    await post();

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(bodyOf(fetch)).not.toHaveProperty('dropExact');
    expect(bodyOf(fetch).listedPrice).toBe(0);
    expect(bodyOf(fetch).kind).toBe('FETCH');
  });

  it('puts each field error of a 400 beside its field, and keeps what the person typed', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      json(400, {
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Some fields need fixing.',
          requestId: 'req-1',
          fields: { deadline: 'Must be at least 10 minutes from now', title: 'Too short for the board' },
        },
      }),
    );
    renderPost(fetch);
    await fillTheForm();
    await post();

    await waitFor(() => expect(screen.getByLabelText('What do you need?')).toHaveAccessibleDescription(/Too short for the board/));
    expect(screen.getByRole('radiogroup', { name: 'By when?' })).toHaveAccessibleDescription(/Must be at least 10 minutes from now/);
    expect(screen.getByLabelText('Where from?')).toBeValid();
    expect(screen.getByLabelText('What do you need?')).toHaveValue('Bring a litre of milk from the parlour');
    expect(screen.getByTestId('address')).toHaveTextContent('/post');
    expect(screen.getByRole('button', { name: 'Post this job' })).toBeEnabled();
  });

  it('shows the reason of a blocked item beside the title, as the API wrote it, and keeps the text', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      json(422, { error: { code: 'ITEM_BLOCKED', message: 'Rajai does not post jobs for weapons.', requestId: 'req-2' } }),
    );
    renderPost(fetch);
    await fillTheForm();
    await post();

    await waitFor(() => expect(screen.getByLabelText('What do you need?')).toHaveAccessibleDescription(/Rajai does not post jobs for weapons\./));
    expect(screen.getByLabelText('What do you need?')).toBeInvalid();
    expect(screen.getByLabelText('What do you need?')).toHaveValue('Bring a litre of milk from the parlour');
    expect(screen.getByLabelText('Where from?')).toHaveValue('Campus parlour');
    expect(screen.getByLabelText('What will you pay?')).toHaveValue('40');
    expect(screen.getByTestId('address')).toHaveTextContent('/post');
  });

  it('says so in one banner when the post gets no answer, and keeps the text', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    renderPost(fetch);
    await fillTheForm();
    await post();

    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach Rajai. Check your connection and try again.");
    expect(screen.getByLabelText('What do you need?')).toHaveValue('Bring a litre of milk from the parlour');
    expect(screen.getByRole('button', { name: 'Post this job' })).toBeEnabled();
  });

  it('takes no second press while the post is on its way', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise<Response>(() => {}));
    renderPost(fetch);
    await fillTheForm();
    await post();

    const button = screen.getByRole('button', { name: 'Posting' });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('the place of a post', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('offers no box when the app knows no place, and posts none', async () => {
    localStorage.setItem('rajai.place.sub-ravi', JSON.stringify({ choice: 'no' }));
    const fetch = created();
    renderPost(fetch);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await fillTheForm();
    await post();

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(bodyOf(fetch)).not.toHaveProperty('lat');
    expect(bodyOf(fetch)).not.toHaveProperty('lon');
  });

  it('posts no place while the box is not ticked', async () => {
    localStorage.setItem('rajai.place.sub-ravi', JSON.stringify({ choice: 'yes', lat: 28.61, lon: 77.21 }));
    const fetch = created();
    renderPost(fetch);
    expect(screen.getByRole('checkbox', { name: 'Show this job to people near me' })).not.toBeChecked();
    await fillTheForm();
    await post();

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(bodyOf(fetch)).not.toHaveProperty('lat');
    expect(bodyOf(fetch)).not.toHaveProperty('lon');
  });

  it('posts the place with two decimals at most when the box is ticked', async () => {
    localStorage.setItem('rajai.place.sub-ravi', JSON.stringify({ choice: 'yes', lat: 28.613912, lon: 77.209021 }));
    const fetch = created();
    renderPost(fetch);
    await fillTheForm();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show this job to people near me' }));
    await post();

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(bodyOf(fetch).lat).toBe(28.61);
    expect(bodyOf(fetch).lon).toBe(77.21);
    expect(String(fetch.mock.calls[0]![1]!.body)).not.toMatch(/28\.613|77\.209/);
  });

  it('ties a field error of the place to the box, so a screen reader says it with the box', async () => {
    localStorage.setItem('rajai.place.sub-ravi', JSON.stringify({ choice: 'yes', lat: 28.61, lon: 77.21 }));
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      json(400, { error: { code: 'VALIDATION_FAILED', message: 'Some fields are wrong.', requestId: 'r-1', fields: { lat: 'Too far north' } } }),
    );
    renderPost(fetch);
    await fillTheForm();
    const box = screen.getByRole('checkbox', { name: 'Show this job to people near me' });
    await userEvent.click(box);
    await post();

    await waitFor(() => expect(box).toHaveAttribute('aria-invalid', 'true'));
    expect(box).toHaveAccessibleDescription(expect.stringContaining('Too far north'));
  });
});

describe('the values of the form', () => {
  it('sets several fields at once and leaves the others as they were', () => {
    const { result } = renderHook(() => usePostForm());
    act(() => result.current.fill({ details: 'The blue packet.' }));
    act(() => result.current.fill({ kind: 'BORROW', title: 'A controller for tonight', pickup: 'Any hostel', price: '45' }));

    expect(result.current.values).toMatchObject({
      kind: 'BORROW',
      title: 'A controller for tonight',
      details: 'The blue packet.',
      pickup: 'Any hostel',
      dropArea: '',
      price: '45',
    });
  });
});
