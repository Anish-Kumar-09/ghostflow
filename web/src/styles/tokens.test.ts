import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf('}', start));
  const tokens: Record<string, string> = {};
  for (const match of body.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) tokens[match[1] ?? ''] = match[2] ?? '';
  return tokens;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

const TEXT = ['--text', '--text-soft', '--muted', '--accent', '--ghost', '--red', '--type-l', '--type-r', '--type-a', '--type-c', '--type-n'];
const SURFACES = ['--bg', '--surface', '--surface-2'];
const root = block(':root');
const scopes: [string, Record<string, string>][] = [
  ['workspace', root],
  ['start', { ...root, ...block('.start') }],
];

describe('design tokens (criterion 8.3)', () => {
  for (const [scope, tokens] of scopes) {
    for (const text of TEXT) {
      for (const surface of SURFACES) {
        it(`${text} on ${surface} (${scope}) is at least 4.5:1`, () => {
          const ratio = contrast(tokens[text] ?? '', tokens[surface] ?? '');
          expect(ratio, `${tokens[text]} on ${tokens[surface]} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }

  it('the ink of a filled accent control reads on the accent', () => {
    expect(contrast(root['--accent-ink'] ?? '', root['--accent'] ?? '')).toBeGreaterThanOrEqual(4.5);
  });

  it('the ink of the punched card reads on the cream', () => {
    expect(contrast(root['--ink'] ?? '', root['--cream'] ?? '')).toBeGreaterThanOrEqual(4.5);
  });

  it('the control border is at least 3:1 on the surfaces', () => {
    for (const surface of SURFACES) expect(contrast(root['--line-strong'] ?? '', root[surface] ?? '')).toBeGreaterThanOrEqual(3);
  });
});