export type PolicyCategory = 'TOBACCO' | 'ALCOHOL' | 'VAPE' | 'DRUGS' | 'WEAPONS' | 'PROXY';

// `exact` marks a term that turns into an ordinary word when its doubled letter is cut to one:
// weed -> wed, beer -> ber (a fruit), beedi -> bedi (a surname), juul -> jul.
export type Term = { term: string; category: PolicyCategory; exact?: true };

// The order is part of the table. The first term that matches decides the category.
export const TERMS: readonly Term[] = [
  { term: 'cigarette', category: 'TOBACCO' },
  { term: 'cig', category: 'TOBACCO' },
  { term: 'ciggy', category: 'TOBACCO' },
  { term: 'cigar', category: 'TOBACCO' },
  { term: 'sutta', category: 'TOBACCO' },
  { term: 'gold flake', category: 'TOBACCO' },
  { term: 'marlboro', category: 'TOBACCO' },
  { term: 'bidi', category: 'TOBACCO' },
  { term: 'tambaku', category: 'TOBACCO' },
  { term: 'gutka', category: 'TOBACCO' },
  { term: 'gutkha', category: 'TOBACCO' },
  { term: 'khaini', category: 'TOBACCO' },
  { term: 'hookah', category: 'TOBACCO' },
  { term: 'सिगरेट', category: 'TOBACCO' },
  { term: 'सिगरेटें', category: 'TOBACCO' },
  { term: 'बीड़ी', category: 'TOBACCO' },
  { term: 'बीडी', category: 'TOBACCO' },
  { term: 'beedi', category: 'TOBACCO', exact: true },

  { term: 'daaru', category: 'ALCOHOL' },
  { term: 'daru', category: 'ALCOHOL' },
  { term: 'sharab', category: 'ALCOHOL' },
  { term: 'sharaab', category: 'ALCOHOL' },
  { term: 'old monk', category: 'ALCOHOL' },
  { term: 'vodka', category: 'ALCOHOL' },
  { term: 'whisky', category: 'ALCOHOL' },
  { term: 'whiskey', category: 'ALCOHOL' },
  { term: 'rum', category: 'ALCOHOL' },
  { term: 'wine', category: 'ALCOHOL' },
  { term: 'liquor', category: 'ALCOHOL' },
  { term: 'booze', category: 'ALCOHOL' },
  { term: 'brandy', category: 'ALCOHOL' },
  { term: 'दारू', category: 'ALCOHOL' },
  { term: 'दारु', category: 'ALCOHOL' },
  { term: 'शराब', category: 'ALCOHOL' },
  { term: 'beer', category: 'ALCOHOL', exact: true },

  { term: 'vape', category: 'VAPE' },
  { term: 'vaping', category: 'VAPE' },
  { term: 'juul', category: 'VAPE', exact: true },

  { term: 'ganja', category: 'DRUGS' },
  { term: 'charas', category: 'DRUGS' },
  { term: 'cocaine', category: 'DRUGS' },
  { term: 'mdma', category: 'DRUGS' },
  { term: 'lsd', category: 'DRUGS' },
  { term: 'गांजा', category: 'DRUGS' },
  { term: 'गाँजा', category: 'DRUGS' },
  { term: 'weed', category: 'DRUGS', exact: true },

  { term: 'pistol', category: 'WEAPONS' },
  { term: 'gun', category: 'WEAPONS' },
  { term: 'revolver', category: 'WEAPONS' },
  { term: 'rifle', category: 'WEAPONS' },

  { term: 'proxy', category: 'PROXY' },
  { term: 'proxies', category: 'PROXY' },
  { term: 'mark my attendance', category: 'PROXY' },
  { term: 'mark attendance', category: 'PROXY' },
  { term: 'fake attendance', category: 'PROXY' },
];

// A match of one of these is taken out of the text before any term is tried.
export const ALLOW_PHRASES: readonly string[] = [
  'glue gun',
  'heat gun',
  'hot air gun',
  'soldering gun',
  'staple gun',
  'water gun',
  'nerf gun',
  'spray gun',
  'massage gun',
  'proxy server',
  'proxy settings',
  'proxy pattern',
  'proxy design',
  'proxy config',
  'root beer',
  'ginger beer',
  'weed killer',
];
