// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../src/styles/tokens.css', import.meta.url)), 'utf8');

/** The hex value of a token, following one `var()` to another token. */
function hex(name: string): string {
  const value = new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1]?.trim();
  if (value === undefined) throw new Error(`tokens.css has no --${name}`);
  const alias = /^var\(--([a-z0-9-]+)\)$/.exec(value);
  return alias ? hex(alias[1]!) : value;
}

function luminance(colour: string): number {
  const channel = (at: number) => {
    const value = parseInt(colour.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(text: string, surface: string): number {
  const [light, dark] = [luminance(hex(text)), luminance(hex(surface))].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

// Each pair of text and surface that a component puts together.
const pairs: [text: string, surface: string, where: string][] = [
  ['on-field', 'neel-700', 'a heading on the field'],
  ['on-field-muted', 'neel-700', 'a quiet line on the field'],
  ['on-field-muted', 'neel-950', 'a tab that is not open'],
  ['haldi-400', 'neel-950', 'the open tab'],
  ['haldi-300', 'neel-950', 'the development tag'],
  ['ink', 'rui-50', 'text on a patch'],
  ['ink-muted', 'rui-50', 'a quiet line on a patch'],
  ['ink-muted', 'rui-100', 'a quiet line in a well'],
  ['ink-muted', 'rui-200', 'a button that cannot be pressed'],
  ['neel-700', 'rui-100', 'the kind of a job'],
  ['neel-700', 'rui-50', 'a link in the sign-in'],
  ['neel-900', 'haldi-400', 'a price, and the main button'],
  ['neel-900', 'haldi-300', 'the main button under a pointer'],
  ['majith-600', 'rui-50', 'an error line under a field'],
  ['majith-700', 'majith-50', 'the error banner'],
  ['rui-50', 'majith-600', 'the danger button'],
  ['rui-50', 'patta-600', 'the done stamp'],
  ['ink-faint', 'paper', 'a placeholder'],
  ['ink', 'paper', 'what a person typed'],
];

describe('the colours of tokens.css', () => {
  it.each(pairs)('%s on %s meets WCAG AA for text (%s)', (text, surface) => {
    expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('can fail: the field colour on the deepest indigo is not readable', () => {
    expect(contrast('neel-700', 'neel-950')).toBeLessThan(4.5);
  });
});
