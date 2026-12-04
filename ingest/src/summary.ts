import type { Calibration } from './calibrate/types.ts';
import { PRESET_IDS, PRESETS, type PresetId } from './scenarios/presets.ts';
import type { Snapshot } from './snapshot.ts';

/** A named set of overrides, resolved for one repository (the reviewer preset uses its calibrated headcount). */
export interface PresetDef {
  readonly id: PresetId;
  readonly label: string;
  readonly overrides: Readonly<Record<string, number>>;
}

/** What the browser knows about one repository. No PR record is in it, only counts (product rules). */
export interface RepoSummary {
  /** `owner/name`. */
  readonly repo: string;
  readonly asOf: string;
  readonly windowStart: string;
  /** Records in the Snapshot. */
  readonly prCount: number;
  /** Agent PRs in the Snapshot. A lower bound, since footers and logins find only some of them. */
  readonly agentPrCount: number;
  /** `agentPrCount / prCount`, 0 when there are no PRs. */
  readonly agentShare: number;
  readonly reworkPrCount: number;
  /** Set when the twin was calibrated on a sample of a busy repository: GitHub's count of all PRs the sample stands for. */
  readonly sampledFrom?: number;
  /** With `sampledFrom`: the distinct PRs actually read. */
  readonly sampleRead?: number;
  readonly calibration: Calibration;
  readonly presets: readonly PresetDef[];
}

/**
 * The counts and calibration of one repository, with the four presets resolved against it. Pure: the build plugin
 * (preloaded repositories) and `api/twin` (any repository) both call it, so one function defines what a twin holds.
 */
export function summarizeRepo(snapshot: Snapshot, calibration: Calibration): RepoSummary {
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