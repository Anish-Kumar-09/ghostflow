import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseRepoInput } from './parse-repo-input.ts';

const part = fc.stringMatching(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,18}$/).filter((p) => !p.endsWith('.git'));

describe('parseRepoInput', () => {
  it('reads the plain form, URL forms and their decorations', () => {
    for (const text of [
      'grafana/grafana',
      '  grafana/grafana  ',
      'https://github.com/grafana/grafana',
      'http://www.github.com/grafana/grafana/',
      'github.com/grafana/grafana.git',
      'https://github.com/grafana/grafana/tree/main/docs',
      'https://github.com/grafana/grafana?tab=readme#top',
      'grafana/grafana.git',
    ]) {
      expect(parseRepoInput(text)).toEqual({ ok: true, repo: 'grafana/grafana' });
    }
  });

  it('keeps the letter case the person used', () => {
    expect(parseRepoInput('GRAFANA/Grafana')).toEqual({ ok: true, repo: 'GRAFANA/Grafana' });
  });

  it('refuses junk with a reason', () => {
    for (const text of ['', '   ', 'grafana', '/grafana', 'grafana/', 'a/b/c', '../x', 'a/..', './.', 'a b/c', 'a/b c', 'a/b?x', 'https://github.com/only', 'ä/ö', 'a/.git']) {
      const result = parseRepoInput(text);
      expect(result.ok, text).toBe(false);
      if (!result.ok) expect(result.reason.length).toBeGreaterThan(0);
    }
  });

  // Feature: resurrection-ui, Property 5: parseRepoInput accepts exactly the valid spellings
  it('Property 5: valid spellings parse to owner/name', () => {
    fc.assert(
      fc.property(part, part, (owner, name) => {
        fc.pre(owner !== '.' && owner !== '..' && name !== '.' && name !== '..');
        const expected = { ok: true, repo: `${owner}/${name}` };
        for (const text of [`${owner}/${name}`, ` ${owner}/${name} `, `https://github.com/${owner}/${name}`, `github.com/${owner}/${name}.git`, `https://github.com/${owner}/${name}/tree/x?y#z`]) {
          expect(parseRepoInput(text)).toEqual(expected);
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: resurrection-ui, Property 5: parseRepoInput accepts exactly the valid spellings
  it('Property 5: bad characters, missing parts, dot parts and extra parts are refused', () => {
    fc.assert(
      fc.property(part, part, fc.constantFrom(' ', '*', '?', '@', ':', '\u00e4', '#', '%'), (owner, name, bad) => {
        expect(parseRepoInput(`${owner}${bad}x/${name}`).ok).toBe(false);
        expect(parseRepoInput(`${owner}/${name}${bad}x`).ok).toBe(false);
        expect(parseRepoInput(owner).ok).toBe(false);
        expect(parseRepoInput(`${owner}/`).ok).toBe(false);
        expect(parseRepoInput(`${owner}/${name}/extra`).ok).toBe(false);
        expect(parseRepoInput(`./${name}`).ok).toBe(false);
        expect(parseRepoInput(`${owner}/..`).ok).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});