// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fixtureModel, fixtureTwin } from '../app.testutil.ts';
import type { TwinRepo } from '../data/types.ts';
import { PipelinePanel, staleOpenSentence } from './PipelinePanel.tsx';

afterEach(cleanup);

const twin = fixtureTwin();
const stale = { percentile: 0.95, cutoffWeeks: 2.44, openPrs: 1234, stale: 357, staleWaiting: 178, staleInReview: 179 };

function withStale(value: TwinRepo['calibration']['staleOpen']): TwinRepo {
  return { ...twin, calibration: { ...twin.calibration, staleOpen: value } };
}

describe('the stale open PRs line of the twin view', () => {
  it('says how many open PRs week 0 leaves out, of how many, and the cutoff with where it comes from', () => {
    expect(staleOpenSentence(withStale(stale))).toBe(
      'Week 0 leaves out 357 stale open PRs (of 1,234 open at the snapshot), which are older than 2.4 weeks, ' +
        'the 95th percentile of the time to merge in the training weeks.',
    );
  });

  it('uses the singular for one PR, and says so when none is stale', () => {
    expect(staleOpenSentence(withStale({ ...stale, stale: 1, openPrs: 40 }))).toContain('leaves out 1 stale open PR (of 40 open');
    expect(staleOpenSentence(withStale({ ...stale, stale: 1, openPrs: 40 }))).toContain('which is older than');
    expect(staleOpenSentence(withStale({ ...stale, stale: 0, openPrs: 40 }))).toContain('none is older than 2.4 weeks');
  });

  it('does not claim a cutoff when the file has none', () => {
    expect(staleOpenSentence(withStale(null))).toBe('Week 0 holds the PRs open at the snapshot.');
  });

  it('is the one line about it in the panel, next to the reviewed-by-a-bot note', () => {
    const { container } = render(<PipelinePanel twin={withStale(stale)} model={fixtureModel()} />);
    const text = container.textContent ?? '';
    expect(text.match(/stale open PRs/g)).toHaveLength(1);
    expect(text).toContain('Week 0 leaves out 357 stale open PRs');
    expect(text).not.toContain('including old ones');
  });
});
