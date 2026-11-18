import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENGINE_SEMANTICS_VERSION } from '@reality-twin/engine';
import { serializeSnapshot } from '../snapshot.ts';
import { calibrationPath, readCalibrationFile, snapshotPath, writeSnapshotFile } from '../repo-files.ts';
import { agentHeavySnapshot } from '../testing/hand-records.testutil.ts';
import { burstyArrivals, humanCount, syntheticSnapshot, withWeeks, type SyntheticTruth } from '../testing/synthetic.testutil.ts';
import { calibrate, serializeCalibration } from './calibrate.ts';
import { calibrateRepo, describeCalibration } from './run.ts';
import { DEFAULT_GRIDS as G } from './search.ts';

const TRUTH: SyntheticTruth = {
  REVRATE: G.REVRATE[9] ?? 0,
  REVDLY: G.REVDLY[10] ?? 0,
  REWTIM: G.REWTIM[7] ?? 0,
  REVIEWERS: 6,
  DEFH: 0.3,
  arrivals: burstyArrivals(),
};

vi.setConfig({ testTimeout: 120_000 });

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'rt-calibrate-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  vi.unstubAllGlobals();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('calibrate on a synthetic Snapshot (criteria 4.1, 4.4, 4.6)', () => {
  const snapshot = syntheticSnapshot(TRUTH);
  const result = calibrate(snapshot);

  it('fits on weeks 0 to 25 and scores on the 13 weeks after', () => {
    expect(result.settings).toEqual({ trainWeeks: 26, holdoutWeeks: 13 });
    expect(result.holdoutError.weeks).toBe(13);
    expect(result.trainingError.weeks).toBe(26);
  });

  it('records the repository, the Snapshot hash and the engine version', () => {
    expect(result.repo).toBe('o/synthetic');
    expect(result.snapshotHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.engineVersion).toBe(ENGINE_SEMANTICS_VERSION);
  });

  it('holds the measured and fitted constants and the pooled flags', () => {
    expect(Object.keys(result.constants).sort()).toEqual(
      ['AGDEF', 'AGREV', 'AGSHR', 'AGSIZE', 'ARRATE', 'DEFH', 'REVDLY', 'REVIEWERS', 'REVRATE', 'REWTIM'],
    );
    expect(result.constants.REVRATE).toBeCloseTo(TRUTH.REVRATE, 6);
    expect(result.pooled).toEqual(['AGSIZE', 'AGREV', 'AGDEF']);
    expect(result.pooledFrom).toBe(0);
  });

  it('beats the baseline on data that the model itself made', () => {
    expect(result.verdict).toBe('beats-baseline');
    expect(result.holdoutError.mergesMape ?? 1).toBeLessThan(result.baselineError.mergesMape ?? 0);
    expect(result.holdoutError.wipMape ?? 1).toBeLessThan(result.baselineError.wipMape ?? 0);
  });

  it('reports a forecast start taken from the whole Window', () => {
    expect(result.forecast.ARRATE).toBeCloseTo((TRUTH.arrivals.slice(-13).reduce((a, b) => a + b, 0)) / 13, 9);
    expect(result.forecast.BKLG0).toBeGreaterThanOrEqual(0);
  });

  it('has a Run_ID for the training run and one for the holdout run, and they differ', () => {
    expect(result.runIds.training).toMatch(/^[0-9a-f]{64}$/);
    expect(result.runIds.holdout).toMatch(/^[0-9a-f]{64}$/);
    expect(result.runIds.training).not.toBe(result.runIds.holdout);
  });

  it('says does-not when the baseline is closer than the model', () => {
    // The holdout weeks repeat the last 4 training weeks exactly, so the baseline is exact and the model cannot be closer.
    const train = snapshot.series;
    const meanMerges = [22, 23, 24, 25].reduce((s, w) => s + (train[w]?.merged.all ?? 0), 0) / 4;
    const meanWip = [22, 23, 24, 25].reduce((s, w) => s + (train[w]?.openAtEnd.all ?? 0), 0) / 4;
    const flat = withWeeks(snapshot, (e) => (e.week >= 26 ? { merged: humanCount(meanMerges), openAtEnd: humanCount(meanWip) } : {}));
    const flatResult = calibrate(flat);
    expect(flatResult.baselineError.mergesMape).toBe(0);
    expect(flatResult.verdict).toBe('does-not');
  });

  it('counts holdout weeks with an actual of 0 as left out', () => {
    const zeroed = withWeeks(snapshot, (e) => (e.week === 28 ? { merged: humanCount(0), openAtEnd: humanCount(0) } : {}));
    const r = calibrate(zeroed);
    expect(r.holdoutError.mergesWeeksUsed).toBe(12);
    expect(r.holdoutError.wipWeeksUsed).toBe(12);
    expect(r.baselineError.mergesWeeksUsed).toBe(12);
  });

  it('takes the multipliers from a pool Snapshot with 20 or more agent PRs and flags them', () => {
    const pooled = calibrate(snapshot, { pool: [agentHeavySnapshot('o/big')], grid: { REVRATE: [2], REVDLY: [0.5], REWTIM: [1.5] } });
    expect(pooled.pooled).toEqual(['AGSIZE', 'AGREV', 'AGDEF']);
    expect(pooled.pooledFrom).toBe(1);
    expect(pooled.constants.AGSIZE).toBeCloseTo(3, 12);
    expect(pooled.constants.AGREV).toBeCloseTo(2, 12);
    expect(pooled.constants.AGDEF).toBeCloseTo(11 / 6, 12);
  });

  it('with no qualifying pool Snapshot the multipliers are 1 and pooledFrom is 0', () => {
    const none = calibrate(snapshot, { pool: [snapshot], grid: { REVRATE: [2], REVDLY: [0.5], REWTIM: [1.5] } });
    expect(none.pooled).toEqual(['AGSIZE', 'AGREV', 'AGDEF']);
    expect(none.pooledFrom).toBe(0);
    expect([none.constants.AGSIZE, none.constants.AGREV, none.constants.AGDEF]).toEqual([1, 1, 1]);
  });

  it('rejects a split outside 4 to 39 weeks', () => {
    expect(() => calibrate(snapshot, { trainWeeks: 2 })).toThrow(/split of 4 to 39/);
  });
});

describe('the Calibration_File', () => {
  const result = calibrate(syntheticSnapshot(TRUTH));

  it('is canonical JSON: LF line endings, sorted keys, final newline, same text twice', () => {
    const text = serializeCalibration(result);
    expect(text.includes('\r')).toBe(false);
    expect(text.endsWith('}\n')).toBe(true);
    expect(serializeCalibration(structuredClone(result))).toBe(text);
    const keys = Object.keys(JSON.parse(text) as Record<string, unknown>);
    expect(keys).toEqual([...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  });
});

describe('calibrateRepo and npm run calibrate (criterion 4.1)', () => {
  it('reads the Snapshot, writes the Calibration_File next to it, and makes no network request', () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('the network must not be used');
    });
    vi.stubGlobal('fetch', fetchSpy);
    const dir = tempDir();
    const snapshot = syntheticSnapshot(TRUTH, 'acme/widgets');
    writeSnapshotFile(dir, snapshot);
    const { calibration, path } = calibrateRepo(dir, 'acme/widgets');
    expect(path).toBe(calibrationPath(dir, 'acme/widgets'));
    expect(existsSync(path)).toBe(true);
    expect(readCalibrationFile(path)).toEqual(JSON.parse(JSON.stringify(calibration)));
    expect(readFileSync(path, 'utf8')).toBe(serializeCalibration(calibration));
    expect(fetchSpy).not.toHaveBeenCalled();
    // The Snapshot is untouched.
    expect(readFileSync(snapshotPath(dir, 'acme/widgets'), 'utf8')).toBe(serializeSnapshot(snapshot));
  });

  it('tells the user to fetch first when there is no Snapshot', () => {
    expect(() => calibrateRepo(tempDir(), 'acme/missing')).toThrow(/npm run fetch -w ingest -- acme\/missing first/);
  });

  it('the calibration modules import nothing that touches the network', () => {
    const source = ['calibrate', 'backtest', 'fit', 'measure', 'pooled', 'forecast', 'run', 'search', 'metrics', 'model-run', 'views']
      .map((name) => readFileSync(new URL(`./${name}.ts`, import.meta.url), 'utf8'))
      .join('\n');
    expect(source).not.toMatch(/github\/|fetch\(|node:https?|node:net/);
  });

  it('describes the verdict in plain words with both errors, the pooled constants and the verdict', () => {
    const text = describeCalibration(calibrate(syntheticSnapshot(TRUTH)));
    expect(text).toContain('fitted on weeks 0 to 25');
    expect(text).toContain('baseline');
    expect(text).toContain('Pooled constants: AGSIZE, AGREV, AGDEF (no other Snapshot qualified, so they are 1).');
    expect(text).toContain('Verdict: beats-baseline');
  });
});
