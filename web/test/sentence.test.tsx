import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Component as Post } from '../src/routes/Post';
import { job, json } from './fixtures';
import { renderScreen } from './render';

const sentence = 'milk from the parlour to BH-3 by 9 for 20';
const draft = { title: 'Milk', pickup: 'the parlour', dropArea: 'BH-3', listedPrice: 20 };

const field = (label: string) => screen.getByLabelText(label);
const enter = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const fill = (text = sentence) => {
  enter('Describe your job in one sentence', text);
  fireEvent.click(screen.getByRole('button', { name: 'Fill the form' }));
};

describe('the sentence box', () => {
  beforeEach(() => localStorage.clear());

  it('fills four supplied fields, leaves existing choices and details, and sends no job', async () => {
    const send = vi.fn<typeof fetch>(async () => json(200, { draft }));
    renderScreen(<Post />, send, '/post');
    enter('Anything else?', 'The blue packet');
    enter('Your exact door', 'Room 214');
    fireEvent.click(screen.getByRole('radio', { name: 'Borrow' }));
    fireEvent.click(screen.getByRole('radio', { name: '2 hours' }));
    fill();

    expect(await screen.findByText('Check the filled fields before posting.')).toBeVisible();
    expect(field('What do you need?')).toHaveValue('Milk');
    expect(field('Where from?')).toHaveValue('the parlour');
    expect(field('Where to?')).toHaveValue('BH-3');
    expect(field('What will you pay?')).toHaveValue('20');
    expect(field('Anything else?')).toHaveValue('The blue packet');
    expect(field('Your exact door')).toHaveValue('Room 214');
    expect(screen.getByRole('radio', { name: 'Borrow' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '2 hours' })).toBeChecked();
    expect(field('What do you need?')).toHaveAttribute('data-sentence-filled');
    expect(field('Anything else?')).not.toHaveAttribute('data-sentence-filled');
    expect(send).toHaveBeenCalledTimes(1);
    expect(new URL(String(send.mock.calls[0]?.[0])).pathname).toBe('/v1/assist/parse');
    expect(send.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ text: sentence }));
  });

  it('leaves a working form when the parse call fails', async () => {
    const send = vi.fn<typeof fetch>(async (url) => {
      if (new URL(String(url)).pathname === '/v1/assist/parse') throw new TypeError('Failed to fetch');
      return json(201, { job });
    });
    renderScreen(<Post />, send, '/post');
    enter('What do you need?', 'Blue packet');
    fill();

    expect(await screen.findByText("Couldn't read that sentence. You can still fill the form by hand.")).toBeVisible();
    expect(field('What do you need?')).toHaveValue('Blue packet');
    enter('Where from?', 'Campus parlour');
    enter('Where to?', 'BH-3');
    enter('What will you pay?', '20');
    fireEvent.click(screen.getByRole('button', { name: 'Post this job' }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(new URL(String(send.mock.calls[1]?.[0])).pathname).toBe('/v1/jobs');
    expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toMatchObject({ title: 'Blue packet', listedPrice: 20 });
  });

  it.each([
    ['DRUGS', 'Rajai does not post jobs for drugs.'],
    ['WEAPONS', 'Rajai does not post jobs for weapons.'],
    ['PROXY', "Rajai does not post jobs for marking someone's attendance."],
  ])('shows the %s refusal and still fills the draft', async (category, message) => {
    renderScreen(<Post />, async () => json(200, { draft, blocked: { category, matched: 'example' } }), '/post');
    fill();
    expect(await screen.findByText(message)).toBeVisible();
    expect(field('What do you need?')).toHaveValue('Milk');
  });

  it('asks for a time when the parsed deadline has no matching preset', async () => {
    const deadline = new Date(Date.now() + 90 * 60_000).toISOString();
    renderScreen(<Post />, async () => json(200, { draft: { ...draft, deadline } }), '/post');
    fireEvent.click(screen.getByRole('radio', { name: '4 hours' }));
    fill();
    expect(await screen.findByText('Choose a deadline under “By when?”')).toBeVisible();
    expect(screen.getByRole('radio', { name: '4 hours' })).toBeChecked();
  });

  it('fills a matching deadline preset and accepts zero rupees', async () => {
    const deadline = new Date(Date.now() + 30 * 60_000).toISOString();
    renderScreen(<Post />, async () => json(200, { draft: { deadline, listedPrice: 0 } }), '/post');
    fill();
    expect(await screen.findByText('Check the filled fields before posting.')).toBeVisible();
    expect(screen.getByRole('radio', { name: '30 min' })).toBeChecked();
    expect(field('What will you pay?')).toHaveValue('0');
  });
});
