import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { ENGINE_SEMANTICS_VERSION, linePrint } from '@reality-twin/engine';
import { PRESET_IDS, PRESETS, readCalibrationFile, readSnapshotFile } from '@reality-twin/ingest';
import { PARAMETERS } from '@reality-twin/api/shared/parameters';
import { moreReviewers } from '@reality-twin/ingest';
import { checkModel } from '../src/twin/model.ts';
import { runPlotted } from '../src/twin/run-scenario.ts';
import { buildHeroPlot, buildTwinData, HERO_REPO } from './build-twin-data.ts';

const FIXTURE_DIR = fileURLToPath(new URL('../test-data/repos/', import.meta.url));
const MODEL = readFileSync(new URL('../../engine/models/delivery.dyn', import.meta.url), 'utf8');
const dirs: string[] = [];

/** A copy of the recorded fixture in a temporary folder, so a test can damage it. */
function fixtureCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'rt-web-data-'));
  dirs.push(dir);
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  return dir;
}

function calibrationFileOf(dir: string): string {
  return join(dir, 'twin-app__fixture.calibration.json');
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('buildTwinData on the recorded fixture (criteria 1.1, 6.4)', () => {
  it('passes one repository and keeps counts only', () => {
    const dir = fixtureCopy();
    const data = buildTwinData(dir, MODEL);
    expect(data.engineVersion).toBe(ENGINE_SEMANTICS_VERSION);
    expect(data.modelText).toBe(MODEL);
    expect(data.parameters).toEqual(PARAMETERS);
    expect(data.repos).toHaveLength(1);

    const [repo] = data.repos;
    const snapshot = readSnapshotFile(join(dir, 'twin-app__fixture.json'));
    expect(repo?.repo).toBe('twin-app/fixture');
    expect(repo?.prCount).toBe(snapshot.records.length);
    expect(repo?.agentPrCount).toBe(snapshot.agentPrCount);
    expect(JSON.stringify(data)).not.toContain('titleHash');
    expect(JSON.stringify(data)).not.toContain('"records"');
  });

  it('resolves the four presets for the repository, the reviewer preset with 10% more reviewers', () => {
    const [repo] = buildTwinData(fixtureCopy(), MODEL).repos;
    expect(repo?.presets.map((preset) => preset.id)).toEqual([
      'agents-40',
      'agents-40-test-gate',
      'agents-40-more-reviewers',
      'cap-pr-size',
    ]);
    const calibrated = readCalibrationFile(join(FIXTURE_DIR, 'twin-app__fixture.calibration.json'));
    const reviewers = repo?.presets.find((preset) => preset.id === 'agents-40-more-reviewers');
    expect(reviewers?.overrides).toEqual({ AGSHR: 0.4, REVIEWERS: moreReviewers(calibrated.constants.REVIEWERS ?? 0) });
  });
});


describe('buildTwinData refuses a bad build (criterion 1.1)', () => {
  it('fails when no repository is found', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rt-web-empty-'));
    dirs.push(dir);
    expect(() => buildTwinData(dir, MODEL)).toThrow(/No repository found/);
  });

  it('fails on a stale engineVersion and names the file', () => {
    const dir = fixtureCopy();
    const file = calibrationFileOf(dir);
    const calibration = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify({ ...calibration, engineVersion: ENGINE_SEMANTICS_VERSION + 1 }), 'utf8');
    expect(() => buildTwinData(dir, MODEL)).toThrow(calibrationFileOf(dir));
  });

  it('fails on a wrong snapshotHash and names both values', () => {
    const dir = fixtureCopy();
    const file = calibrationFileOf(dir);
    const calibration = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify({ ...calibration, snapshotHash: '0'.repeat(64) }), 'utf8');
    expect(() => buildTwinData(dir, MODEL)).toThrow(/snapshotHash 0{64}/);
  });

  it('fails when a Snapshot has no Calibration_File', () => {
    const dir = fixtureCopy();
    rmSync(calibrationFileOf(dir));
    expect(() => buildTwinData(dir, MODEL)).toThrow(/Run npm run calibrate/);
  });
});

describe('the landing page line-printer plot (hero)', () => {
  it('is the engine\'s own line-printer output of the baseline run, made from the data and not drawn by hand', () => {
    const data = buildTwinData(fixtureCopy(), MODEL);
    const [repo] = data.repos;
    if (repo === undefined) throw new Error('no repository');
    const { baseline } = runPlotted(repo, checkModel(MODEL), {});
    expect(data.hero).toEqual({ repo: repo.repo, runId: baseline.runId, text: linePrint(baseline, 0) });
    expect(data.hero?.text).toContain('REALITY TWIN DELIVERY PIPELINE');
    expect(data.hero?.text.split('\n').length).toBeGreaterThan(10);
  });

  it('prints grafana/grafana when it is loaded, and the first repository otherwise', () => {
    const [fixture] = buildTwinData(fixtureCopy(), MODEL).repos;
    if (fixture === undefined) throw new Error('no repository');
    const grafana = { ...fixture, repo: HERO_REPO };
    expect(buildHeroPlot([{ ...fixture, repo: 'a/a' }, grafana], MODEL)?.repo).toBe(HERO_REPO);
    expect(buildHeroPlot([{ ...fixture, repo: 'a/a' }, { ...fixture, repo: 'b/b' }], MODEL)?.repo).toBe('a/a');
    expect(buildHeroPlot([], MODEL)).toBeNull();
  });
});

describe('summarizeRepo as used by the build (resurrection-ui 1.1)', () => {
  /** A copy of the function the plugin used before `summarizeRepo` was extracted. */
  function oldRepoFrom(dir: string): unknown {
    const snapshot = readSnapshotFile(join(dir, 'twin-app__fixture.json'));
    const calibration = readCalibrationFile(join(dir, 'twin-app__fixture.calibration.json'));
    const prCount = snapshot.records.length;
    return {
      repo: snapshot.repo,
      asOf: snapshot.asOf,
      windowStart: snapshot.windowStart,
      prCount,
      agentPrCount: snapshot.agentPrCount,
      agentShare: prCount === 0 ? 0 : snapshot.agentPrCount / prCount,
      reworkPrCount: snapshot.records.filter((record) => record.reworkOf !== null).length,
      calibration,
      presets: PRESET_IDS.map((id) => ({ id, label: PRESETS[id].label, overrides: PRESETS[id].overrides(calibration) })),
    };
  }

  it('gives the same JSON for the recorded repository as the function it replaced', () => {
    const [repo] = buildTwinData(fixtureCopy(), MODEL).repos;
    expect(JSON.stringify(repo)).toBe(JSON.stringify(oldRepoFrom(FIXTURE_DIR)));
  });
});