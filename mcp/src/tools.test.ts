import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  calibrate,
  writeCalibrationFile,
  writeSnapshotFile,
  type Calibration,
} from '@reality-twin/ingest';
import { DEFAULT_GRIDS as G } from '@reality-twin/ingest/src/calibrate/search.ts';
import { burstyArrivals, syntheticSnapshot, type SyntheticTruth } from '@reality-twin/ingest/src/testing/synthetic.testutil.ts';
import { calibrateTool, compareTool, listRepos, simulateTool } from './tools.ts';

vi.setConfig({ testTimeout: 120_000 });

const TRUTH: SyntheticTruth = {
  REVRATE: G.REVRATE[9] ?? 0,
  REVDLY: G.REVDLY[10] ?? 0,
  REWTIM: G.REWTIM[7] ?? 0,
  REVIEWERS: 6,
  DEFH: 0.3,
  arrivals: burstyArrivals(),
};

const REPO = 'o/synthetic';
/** One grid value per fitted constant: keeps each calibration in the tests quick. */
const COARSE = { grid: { REVRATE: [TRUTH.REVRATE], REVDLY: [TRUTH.REVDLY], REWTIM: [TRUTH.REWTIM] } };
const RUN_ID = /^[0-9a-f]{64}$/;
const dirs: string[] = [];

let dir = '';
let calibration: Calibration;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'rt-mcp-'));
  dirs.push(dir);
  const snapshot = syntheticSnapshot(TRUTH, REPO);
  writeSnapshotFile(dir, snapshot);
  calibration = calibrate(snapshot, COARSE);
  writeCalibrationFile(dir, calibration);
});

afterAll(() => {
  for (const path of dirs) rmSync(path, { recursive: true, force: true });
});

/** Every numeric leaf of a tool result that is not the `week` or `value` of a Figure. Such a number has no Run_ID. */
function bareNumbers(value: unknown, path = '$', inFigure = false): string[] {
  if (typeof value === 'number') return inFigure ? [] : [path];
  if (Array.isArray(value)) return value.flatMap((item, index) => bareNumbers(item, `${path}[${index}]`, inFigure));
  if (value !== null && typeof value === 'object') {
    const figure = 'variable' in value && 'runId' in value && 'value' in value;
    return Object.entries(value).flatMap(([key, item]) =>
      bareNumbers(item, `${path}.${key}`, figure && (key === 'week' || key === 'value')),
    );
  }
  return [];
}

describe('list_repos (requirement 6.1)', () => {
  it('lists the Snapshots and whether each has a Calibration_File', () => {
    const listed = listRepos(dir);
    expect(listed.repos).toEqual([{ repo: REPO, asOf: syntheticSnapshot(TRUTH, REPO).asOf, hasCalibration: true }]);
  });

  it('lists nothing for an empty directory', () => {
    const empty = mkdtempSync(join(tmpdir(), 'rt-mcp-empty-'));
    dirs.push(empty);
    expect(listRepos(empty).repos).toEqual([]);
  });
});

describe('simulate (requirements 5.6 and 6.2)', () => {
  it('returns the baseline and the scenario at weeks 4, 8 and 13 with Run_IDs and variable names', () => {
    const out = simulateTool({ repo: REPO, overrides: { AGSHR: 0.4 } }, dir);
    const figures = out.figures.filter((f) => f.side === 'scenario');
    expect(figures.length).toBe(3 * 5);
    expect(new Set(figures.map((f) => f.week))).toEqual(new Set([4, 8, 13]));
    for (const figure of figures) expect(figure.runId).toMatch(RUN_ID);
    expect(new Set(figures.map((f) => f.runId)).size).toBe(1);
  });

  it('gives the verdict and the holdout error with the holdout Run_ID', () => {
    const out = simulateTool({ repo: REPO }, dir);
    expect(out.verdict).toBe(calibration.verdict);
    const holdout = out.figures.filter((f) => f.side === 'holdout');
    expect(holdout.map((f) => f.variable)).toEqual(['holdout.mergesMape', 'holdout.wipMape']);
    for (const figure of holdout) expect(figure.runId).toBe(calibration.runIds.holdout);
  });

  it('every number in the output is a Figure with its variable, week, value and runId', () => {
    const out = simulateTool({ repo: REPO, overrides: { AGSHR: 0.4 }, weeks: 13 }, dir);
    expect(bareNumbers(out)).toEqual([]);
  });

  it('reports only the weeks the run reaches', () => {
    const short = simulateTool({ repo: REPO, weeks: 6 }, dir);
    expect(new Set(short.figures.map((f) => f.week))).toEqual(new Set([4, null]));
  });
});

describe('calibrate (requirement 6.1: from an existing Snapshot, without network, writing nothing)', () => {
  it('re-runs the calibration, with the fitted constants carrying the training Run_ID', () => {
    const out = calibrateTool({ repo: REPO }, dir, COARSE);
    expect(out.verdict).toBe(calibration.verdict);
    const fitted = out.figures.filter((f) => ['REVRATE', 'REVDLY', 'REWTIM'].includes(f.variable));
    expect(fitted).toHaveLength(3);
    for (const figure of fitted) expect(figure.runId).toBe(calibration.runIds.training);
    const measured = out.figures.find((f) => f.variable === 'DEFH');
    expect(measured?.runId).toBeNull();
  });

  it('makes no network request and writes no file', () => {
    const before = readdirSync(dir).sort();
    const fetchSpy = vi.fn(() => {
      throw new Error('the network must not be used');
    });
    vi.stubGlobal('fetch', fetchSpy);
    try {
      calibrateTool({ repo: REPO }, dir, COARSE);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(readdirSync(dir).sort()).toEqual(before);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('every number in the output is a Figure', () => {
    expect(bareNumbers(calibrateTool({ repo: REPO }, dir, COARSE))).toEqual([]);
  });

  it('tells the user to fetch first when there is no Snapshot', () => {
    expect(() => calibrateTool({ repo: 'o/missing' }, dir)).toThrow(/npm run fetch -w ingest -- o\/missing first/);
  });
});

describe('compare (requirements 5.4 and 6.2)', () => {
  it('returns both Run_IDs and, for each week and output, the value of a, of b and the delta', () => {
    const out = compareTool({ repo: REPO, a: {}, b: { AGSHR: 0.4 }, weeks: 13 }, dir);
    expect(out.aRunId).toMatch(RUN_ID);
    expect(out.bRunId).toMatch(RUN_ID);
    expect(out.aRunId).not.toBe(out.bRunId);
    const trio = (side: string) => out.figures.filter((f) => f.side === side);
    expect(trio('a')).toHaveLength(15);
    expect(trio('b')).toHaveLength(15);
    for (const delta of trio('delta')) {
      const a = out.figures.find((f) => f.side === 'a' && f.variable === delta.variable && f.week === delta.week);
      const b = out.figures.find((f) => f.side === 'b' && f.variable === delta.variable && f.week === delta.week);
      expect(delta.value).toBeCloseTo((b?.value ?? 0) - (a?.value ?? 0), 12);
    }
  });

  it('every number in the output is a Figure', () => {
    expect(bareNumbers(compareTool({ repo: REPO, a: {}, b: { AGSHR: 0.4 } }, dir))).toEqual([]);
  });

  it('refuses an override outside its range, naming the constant', () => {
    expect(() => compareTool({ repo: REPO, a: {}, b: { AGSHR: 1.5 } }, dir)).toThrow(/invalid override AGSHR/);
  });
});
