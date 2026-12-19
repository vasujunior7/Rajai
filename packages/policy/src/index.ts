import type { PolicyCategory } from './terms';

export type { PolicyCategory } from './terms';

export function checkPolicy(
  text: string,
): { allowed: true } | { allowed: false; category: PolicyCategory; matched: string } {
  void text;
  return { allowed: true };
}
