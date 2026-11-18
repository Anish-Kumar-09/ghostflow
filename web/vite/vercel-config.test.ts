import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface VercelConfig {
  readonly buildCommand: string;
  readonly outputDirectory: string;
  readonly rewrites: readonly { source: string; destination: string }[];
  readonly functions?: unknown;
}

const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')) as VercelConfig;

describe('vercel.json (criterion 8.5)', () => {
  it('builds with the root build and serves web/dist', () => {
    expect(config.buildCommand).toBe('npm run build');
    expect(config.outputDirectory).toBe('web/dist');
  });

  it('rewrites every path outside /api to the app shell', () => {
    expect(config.rewrites).toEqual([{ source: '/((?!api/).*)', destination: '/index.html' }]);
  });

  it('sets no other function settings', () => {
    expect(config.functions).toBeUndefined();
  });
});
