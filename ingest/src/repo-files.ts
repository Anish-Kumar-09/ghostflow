import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serializeCalibration } from './calibrate/calibrate.ts';
import type { Calibration } from './calibrate/types.ts';
import { codeUnitOrder } from './canonical-json.ts';
import { serializeSnapshot, type Snapshot } from './snapshot.ts';

/** `data/repos/` at the repository root. Generated data lives here and is never edited by hand. */
export const DATA_REPOS_DIR = fileURLToPath(new URL('../../data/repos/', import.meta.url));

const REPO_ID = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;

/** `owner/name` to the file stem `owner__name`. Refuses anything that is not a plain repository id. */
export function repoFileStem(repo: string): string {
  const match = REPO_ID.exec(repo);
  if (match === null) throw new Error(`Expected a repository as owner/name, got "${repo}".`);
  return `${match[1]}__${match[2]}`;
}

export function snapshotPath(dir: string, repo: string): string {
  return join(dir, `${repoFileStem(repo)}.json`);
}

/** Writes the Snapshot with LF line endings and sorted keys. */
export function writeSnapshotFile(dir: string, snapshot: Snapshot): string {
  mkdirSync(dir, { recursive: true });
  const path = snapshotPath(dir, snapshot.repo);
  writeFileSync(path, serializeSnapshot(snapshot), 'utf8');
  return path;
}

export function readSnapshotFile(path: string): Snapshot {
  return JSON.parse(readFileSync(path, 'utf8')) as Snapshot;
}

export function calibrationPath(dir: string, repo: string): string {
  return join(dir, `${repoFileStem(repo)}.calibration.json`);
}

/** Writes the Calibration_File with LF line endings and sorted keys. */
export function writeCalibrationFile(dir: string, calibration: Calibration): string {
  mkdirSync(dir, { recursive: true });
  const path = calibrationPath(dir, calibration.repo);
  writeFileSync(path, serializeCalibration(calibration), 'utf8');
  return path;
}

export function readCalibrationFile(path: string): Calibration {
  return JSON.parse(readFileSync(path, 'utf8')) as Calibration;
}

/** Every Snapshot in `dir`, in code-unit order of file name. A missing directory holds none. */
export function readAllSnapshots(dir: string): Snapshot[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json') && !name.endsWith('.calibration.json') && name.includes('__'))
    .sort(codeUnitOrder)
    .map((name) => readSnapshotFile(join(dir, name)));
}
