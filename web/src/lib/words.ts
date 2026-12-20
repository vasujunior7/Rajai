import { useSyncExternalStore } from 'react';

/**
 * The words of the main buttons and headings, in English and in Hinglish: Hindi as students type
 * it, in Latin letters. English is the default. The choice stays on the phone and goes nowhere.
 */
export type Lang = 'en' | 'hi';

const KEY = 'rajai.lang';

export const WORDS = {
  en: {
    tabBoard: 'Board',
    tabPost: 'Post a job',
    tabMine: 'My jobs',
    openJobs: 'Open jobs',
    onBoard: 'on the board',
    claim: 'Claim this job',
    offer: 'Offer a price',
    backToBoard: 'Back to the board',
    shareWhatsApp: 'Share on WhatsApp',
    shareSheet: 'Share this job',
    postAgain: 'Post again',
    done: 'Done',
    codeForDoor: 'Your code for the door',
    rateAsk: (name: string) => `How was it with ${name}?`,
    todayLine: (errands: string, paid: number) => (paid === 0 ? `Today on campus: ${errands}` : `Today on campus: ${errands} · ₹${paid} to runners`),
    errands: (n: number) => (n === 1 ? '1 errand done' : `${n} errands done`),
    switchTo: 'Hinglish',
    switchLabel: 'Switch the app to Hinglish',
  },
  hi: {
    tabBoard: 'Board',
    tabPost: 'Kaam daalo',
    tabMine: 'Mere kaam',
    openJobs: 'Khule kaam',
    onBoard: 'board pe',
    claim: 'Main le leta hoon',
    offer: 'Apna daam bolo',
    backToBoard: 'Board pe wapas',
    shareWhatsApp: 'WhatsApp pe bhejo',
    shareSheet: 'Kaam share karo',
    postAgain: 'Phir se daalo',
    done: 'Ho gaya!',
    codeForDoor: 'Darwaze ka code',
    rateAsk: (name: string) => `${name} ke saath kaisa raha?`,
    todayLine: (errands: string, paid: number) => (paid === 0 ? `Aaj campus pe: ${errands}` : `Aaj campus pe: ${errands} · ₹${paid} runners ko`),
    errands: (n: number) => (n === 1 ? '1 kaam hua' : `${n} kaam hue`),
    switchTo: 'English',
    switchLabel: 'Switch the app to English',
  },
} satisfies Record<Lang, Record<string, unknown>>;

export type Words = (typeof WORDS)['en'];

const listeners = new Set<() => void>();

function read(): Lang {
  try {
    return globalThis.localStorage?.getItem(KEY) === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

export function setLang(lang: Lang): void {
  try {
    globalThis.localStorage?.setItem(KEY, lang);
  } catch {
    // A browser that keeps nothing still switches for this visit.
  }
  current = lang;
  for (const listener of listeners) listener();
}

let current: Lang = read();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useLang(): Lang {
  return useSyncExternalStore(subscribe, () => current, () => 'en');
}

export function useWords(): Words {
  return WORDS[useLang()];
}
