import type { Calibration, PresetId } from '@reality-twin/ingest';
import type { ParameterSpec } from '@reality-twin/api/shared/parameters';

export type { ParameterSpec };

/** A named set of overrides, resolved for one repository (the reviewer preset uses its calibrated headcount). */
export interface PresetDef {
  readonly id: PresetId;
  readonly label: string;
  readonly overrides: Readonly<Record<string, number>>;
}

/** What the browser knows about one preloaded repository. No PR record is in it, only counts (product rules). */
export interface TwinRepo {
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
  readonly calibration: Calibration;
  readonly presets: readonly PresetDef[];
}

/** The whole build-time payload behind `virtual:twin-data`. */
export interface TwinData {
  readonly engineVersion: number;
  /** The text of `engine/models/delivery.dyn`. */
  readonly modelText: string;
  readonly parameters: readonly ParameterSpec[];
  /** In code-unit order of `repo`. */
  readonly repos: readonly TwinRepo[];
}
