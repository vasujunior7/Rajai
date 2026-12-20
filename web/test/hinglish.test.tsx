import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TabBar } from '../src/components/TabBar';
import { TopBar } from '../src/components/TopBar';
import { setLang, WORDS } from '../src/lib/words';
import { renderScreen } from './render';

afterEach(() => {
  setLang('en');
  localStorage.clear();
});

const shell = (
  <>
    <TopBar title="Board" />
    <TabBar />
  </>
);

describe('Hinglish', () => {
  it('starts in English, and one tap turns the main words to Hinglish', async () => {
    renderScreen(shell, vi.fn());
    expect(screen.getByRole('link', { name: 'Post a job' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Switch the app to Hinglish' }));

    expect(screen.getByRole('link', { name: 'Kaam daalo' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mere kaam' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Switch the app to English' })).toHaveTextContent('English');
  });

  it('keeps the choice on this phone, and switches back', async () => {
    renderScreen(shell, vi.fn());
    await userEvent.click(screen.getByRole('button', { name: 'Switch the app to Hinglish' }));
    expect(localStorage.getItem('rajai.lang')).toBe('hi');

    await userEvent.click(screen.getByRole('button', { name: 'Switch the app to English' }));
    expect(localStorage.getItem('rajai.lang')).toBe('en');
    expect(screen.getByRole('link', { name: 'My jobs' })).toBeInTheDocument();
  });

  it('has every word in both languages', () => {
    expect(Object.keys(WORDS.hi).sort()).toEqual(Object.keys(WORDS.en).sort());
    expect(WORDS.hi.rateAsk('Asha')).toBe('Asha ke saath kaisa raha?');
    expect(WORDS.hi.todayLine(WORDS.hi.errands(3), 75)).toBe('Aaj campus pe: 3 kaam hue · ₹75 runners ko');
  });
});
