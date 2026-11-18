import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { ENGINE_SEMANTICS_VERSION, linePrint } from '@reality-twin/engine';
import {
  calibrationPath,
  PRESET_IDS,
  PRESETS,
  readCalibrationFile,
  readAllSnapshots,
  snapshotPath,
  type Snapshot,
} from '@reality-twin/ingest';
import { PARAMETERS } from '@reality-twin/api/shared/parameters';
import type { HeroPlot, TwinData, TwinRepo } from '../src/data/types.ts';
import { checkModel } from '../src/twin/model.ts';
import { runPlotted } from '../src/twin/run-scenario.ts';

/** Explicit code-unit comparator, so the order never depends on the locale. */
function codeUnitOrder(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** SHA-256 of a file's exact text, as lower-case hex: the value a Calibration_File holds as `snapshotHash`. */
function sha256OfFile(path: string): string {
  return createHash('sha256').update(readFileSync(path, 'utf8'), 'utf8').digest('hex');
}

/** One repository from its Snapshot and Calibration_File. Throws, naming the file, when the pair does not hold. */
function repoFrom(dir: string, snapshot: Snapshot): TwinRepo {
  const snapshotFile = snapshotPath(dir, snapshot.repo);
  const calibrationFile = calibrationPath(dir, snapshot.repo);
  if (!existsSync(calibrationFile)) {
    throw new Error(`Run npm run calibrate -w ingest -- ${snapshot.repo} first (no Calibration_File at ${calibrationFile}).`);
  }
  const calibration = readCalibrationFile(calibrationFile);
  if (calibration.engineVersion !== ENGINE_SEMANTICS_VERSION) {
    throw new Error(
      `${calibrationFile} has engineVersion ${calibration.engineVersion}, but the engine is ${ENGINE_SEMANTICS_VERSION}. Re-run the calibration.`,
    );
  }
  const hash = sha256OfFile(snapshotFile);
  if (calibration.snapshotHash !== hash) {
    throw new Error(
      `${calibrationFile} was made from another Snapshot: snapshotHash ${calibration.snapshotHash}, but ${snapshotFile} hashes to ${hash}.`,
    );
  }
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
    presets: PRESET_IDS.map((id) => ({
      id,
      label: PRESETS[id].label,
      overrides: PRESETS[id].overrides(calibration),
    })),
  };
}

/** The repository whose baseline the landing page prints: grafana/grafana when it is loaded, else the first one. */
export const HERO_REPO = 'grafana/grafana';

/**
 * The engine's line-printer plot of one repository's baseline (a 13-week run with a plot interval of one week), made here
 * from engine output so the landing page shows no picture of its own. The repository is HERO_REPO when loaded.
 */
export function buildHeroPlot(repos: readonly TwinRepo[], modelText: string): HeroPlot | null {
  const twin = repos.find((repo) => repo.repo === HERO_REPO) ?? repos[0];
  if (twin === undefined) return null;
  const { baseline } = runPlotted(twin, checkModel(modelText), {});
  return { repo: twin.repo, runId: baseline.runId, text: linePrint(baseline, 0) };
}

/**
 * Builds the payload of `virtual:twin-data` from `dir` (a `data/repos`-style folder) and the model text. It keeps counts
 * and calibration only: PR records never leave this function. Throws when `dir` holds no repository, or when a Snapshot
 * has no matching Calibration_File, a stale engineVersion or a different snapshotHash.
 */
export function buildTwinData(dir: string, modelText: string): TwinData {
  const snapshots = readAllSnapshots(dir);
  if (snapshots.length === 0) throw new Error(`No repository found in ${dir}. Run npm run fetch and npm run calibrate first.`);
  const repos = snapshots
    .map((snapshot) => repoFrom(dir, snapshot))
    .sort((a, b) => codeUnitOrder(a.repo, b.repo));
  return {
    engineVersion: ENGINE_SEMANTICS_VERSION,
    modelText,
    parameters: PARAMETERS,
    repos,
    hero: buildHeroPlot(repos, modelText),
  };
}
