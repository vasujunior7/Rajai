export type PolicyCategory = 'TOBACCO' | 'ALCOHOL' | 'VAPE' | 'DRUGS' | 'WEAPONS' | 'PROXY';

export type Term = { term: string; category: PolicyCategory; exact?: true };

export const TERMS: readonly Term[] = [];

export const ALLOW_PHRASES: readonly string[] = [];
