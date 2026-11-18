import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config.ts';
import { sha256Hex } from '../hash.ts';
import { parsePr, type RawPr } from './parse-pr.ts';

function raw(overrides: Partial<RawPr> = {}): RawPr {
  return {
    number: 1,
    title: 'Plain title',
    body: null,
    createdAt: '2026-11-10T08:00:00Z',
    mergedAt: null,
    closedAt: null,
    additions: 1,
    deletions: 0,
    changedFiles: 1,
    author: { login: 'alice', __typename: 'User' },
    labels: { nodes: [] },
    reviews: { nodes: [] },
    ...overrides,
  };
}

describe('parsePr', () => {
  it('keeps exactly the record fields and no title or body', () => {
    const record = parsePr(raw({ body: 'some text', title: 'secret title' }), DEFAULT_CONFIG);
    expect(Object.keys(record).sort()).toEqual(
      [
        'additions',
        'authorLogin',
        'authorType',
        'changedFiles',
        'closedAt',
        'createdAt',
        'deletions',
        'firstReviewAt',
        'footerMatch',
        'labels',
        'mergedAt',
        'number',
        'refs',
        'revertsTitleHash',
        'titleHash',
      ].sort(),
    );
    expect(JSON.stringify(record)).not.toContain('some text');
  });

  it('matches a footer case-insensitively', () => {
    expect(parsePr(raw({ body: 'done\n\ngenerated WITH claude code' }), DEFAULT_CONFIG).footerMatch).toBe(true);
    expect(parsePr(raw({ body: 'written by hand' }), DEFAULT_CONFIG).footerMatch).toBe(false);
  });

  it('reads fixes and follow-up to references, sorted and unique', () => {
    const record = parsePr(raw({ body: 'Fixes #12 and follow-up to #7; fixes #12.' }), DEFAULT_CONFIG);
    expect(record.refs).toEqual([7, 12]);
  });

  it('reads the quoted title of a revert as a hash, and hashes every title', () => {
    expect(parsePr(raw({ title: 'Revert "Add retry"' }), DEFAULT_CONFIG).revertsTitleHash).toBe(sha256Hex('Add retry'));
    expect(parsePr(raw({ title: 'Add retry' }), DEFAULT_CONFIG).revertsTitleHash).toBeNull();
    expect(parsePr(raw({ title: 'Add retry' }), DEFAULT_CONFIG).titleHash).toBe(sha256Hex('Add retry'));
  });

  it('takes the first review time and labels in order', () => {
    const record = parsePr(
      raw({
        reviews: { nodes: [{ submittedAt: '2026-11-10T13:00:00Z' }] },
        labels: { nodes: [{ name: 'b' }, { name: 'a' }] },
      }),
      DEFAULT_CONFIG,
    );
    expect(record.firstReviewAt).toBe('2026-11-10T13:00:00Z');
    expect(record.labels).toEqual(['b', 'a']);
  });

  it('records a missing author as ghost', () => {
    const record = parsePr(raw({ author: null }), DEFAULT_CONFIG);
    expect(record.authorLogin).toBe('ghost');
    expect(record.authorType).toBe('Ghost');
  });
});
