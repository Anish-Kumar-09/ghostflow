// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fixtureTwin } from '../app.testutil.ts';
import { describeCalibration } from '../twin/describe-calibration.ts';
import { errorPercent } from '../format.ts';
import { CalibrationCard } from './CalibrationCard.tsx';

afterEach(cleanup);

const { calibration, asOf } = fixtureTwin();

describe('CalibrationCard (criteria 2.3, 2.4, 2.5)', () => {
  it('states training, holdout and naive errors with the weeks scored, for merges and for open WIP', () => {
    const { container } = render(<CalibrationCard calibration={calibration} asOf={asOf} />);
    const text = container.textContent ?? '';
    for (const value of [
      calibration.trainingError.mergesMape,
      calibration.holdoutError.mergesMape,
      calibration.baselineError.mergesMape,
      calibration.trainingError.wipMape,
      calibration.holdoutError.wipMape,
      calibration.baselineError.wipMape,
    ]) {
      expect(text).toContain(errorPercent(value));
    }
    expect(screen.getByRole('row', { name: /Merges per week/ }).textContent).toContain('13 of 13 weeks');
    expect(screen.getByRole('row', { name: /Open PRs/ }).textContent).toContain('13 of 13 weeks');
  });

  it('names a pooled constant', () => {
    render(<CalibrationCard calibration={calibration} asOf={asOf} />);
    expect(calibration.pooled.length).toBeGreaterThan(0);
    for (const name of calibration.pooled) expect(screen.getByText(new RegExp(`\\b${name}\\b`))).toBeTruthy();
  });

  it('says there is no pooled constant when none was pooled', () => {
    render(<CalibrationCard calibration={{ ...calibration, pooled: [] }} asOf={asOf} />);
    expect(screen.getByText(/No constant was pooled/)).toBeTruthy();
  });

  it('says "not measurable" for a null error', () => {
    const nulled = { ...calibration, holdoutError: { ...calibration.holdoutError, mergesMape: null } };
    render(<CalibrationCard calibration={nulled} asOf={asOf} />);
    expect(screen.getByRole('row', { name: /Merges per week/ }).textContent).toContain('not measurable');
  });

  it('states the three limits of the data', () => {
    render(<CalibrationCard calibration={calibration} asOf={asOf} />);
    expect(screen.getByText(/agent count is a lower bound/)).toBeTruthy();
    expect(screen.getByText(/reverts or fixes an earlier merged PR within 30 days/)).toBeTruthy();
    expect(screen.getByText(/REVIEWERS is the number of distinct authors of merged PRs, used as a proxy/)).toBeTruthy();
  });

  it('shows a does-not verdict with the same markup and size as a pass', () => {
    const pass = render(<CalibrationCard calibration={{ ...calibration, verdict: 'beats-baseline' }} asOf={asOf} />);
    const passBadge = pass.container.querySelector('.verdict') as HTMLElement;
    const passShape = passBadge.outerHTML.replace(/data-verdict="[^"]*"|beats-baseline/g, '').replace(/>[^<]*</g, '><');
    cleanup();
    const fail = render(<CalibrationCard calibration={{ ...calibration, verdict: 'does-not' }} asOf={asOf} />);
    const failBadge = fail.container.querySelector('.verdict') as HTMLElement;
    const failShape = failBadge.outerHTML.replace(/data-verdict="[^"]*"|does-not/g, '').replace(/>[^<]*</g, '><');
    expect(failShape).toBe(passShape);
    expect(failBadge.textContent).toContain('did not beat a naive forecast on the last 13 weeks');
    expect(passBadge.textContent).toContain('beat a naive forecast on the last 13 weeks');
  });

  it('lists the earlier calibrations from the history', () => {
    const withHistory = {
      ...calibration,
      history: [{ version: 1, commit: 'cbfac4e', verdict: 'does-not' as const, holdoutWipMape: 0.5, holdoutMergesMape: 0.25 }],
    };
    render(<CalibrationCard calibration={withHistory} asOf={asOf} />);
    expect(screen.getByRole('row', { name: /v1/ }).textContent).toContain('25.0%');
    expect(screen.getByRole('row', { name: /v2 \(shown\)/ })).toBeTruthy();
  });
});

describe('the holdout cell and the comparison column (resurrection-ui 2.1)', () => {
  const grafana = {
    ...calibration,
    verdict: 'does-not' as const,
    holdoutError: { ...calibration.holdoutError, mergesMape: 1.341 },
    baselineError: { ...calibration.baselineError, mergesMape: 1.384 },
  };

  it('does not print "better than naive" or "worse than naive" beside an error', () => {
    const { container } = render(<CalibrationCard calibration={grafana} asOf={asOf} />);
    expect(container.textContent).not.toMatch(/better than naive|worse than naive/);
    const cells = screen.getByRole('row', { name: /Merges per week/ }).querySelectorAll('td');
    expect(cells[0]?.textContent).toBe(errorPercent(calibration.trainingError.mergesMape));
    expect(cells[1]?.textContent).toBe('134.1%');
    expect(cells[2]?.textContent).toBe('138.4%');
  });

  it('says what the numbers say: grafana merges per week is lower, but both are above 100%', () => {
    render(<CalibrationCard calibration={grafana} asOf={asOf} />);
    expect(screen.getByRole('columnheader', { name: 'Twin against naive' })).toBeTruthy();
    expect(screen.getByRole('row', { name: /Merges per week/ }).textContent).toContain(
      'twin 134.1%, naive 138.4%: lower, but both above 100%',
    );
  });

  it('prints the verdict of the file and does not recompute it', () => {
    const { container } = render(<CalibrationCard calibration={grafana} asOf={asOf} />);
    // The twin's error is lower than the naive one, yet the file's verdict is "does-not", and that is what the badge shows.
    expect(container.querySelector('.verdict')?.textContent).toContain('did not beat a naive forecast');
  });
});
describe('describeCalibration', () => {
  it('compares the twin with the naive forecast in words on each output, and leaves it open for a null error', () => {
    const description = describeCalibration({
      ...calibration,
      holdoutError: { ...calibration.holdoutError, mergesMape: 0.1, wipMape: 0.9 },
      baselineError: { ...calibration.baselineError, mergesMape: 0.2, wipMape: 0.5 },
    });
    expect(description.rows.map((row) => row.comparison)).toEqual(['twin 10.0%, naive 20.0%: lower', 'twin 90.0%, naive 50.0%: higher']);
    const unknown = describeCalibration({ ...calibration, baselineError: { ...calibration.baselineError, wipMape: null } });
    expect(unknown.rows[1]?.comparison).toBe('not measurable');
    expect(unknown.rows[1]?.naive).toBe('not measurable');
  });
  it('describes pooled constants with no other snapshot as taking the neutral value', () => {
    expect(describeCalibration({ ...calibration, pooledFrom: 0 }).pooled).toContain('neutral value 1');
    expect(describeCalibration({ ...calibration, pooledFrom: 2 }).pooled).toContain('2 other snapshots');
  });
});
