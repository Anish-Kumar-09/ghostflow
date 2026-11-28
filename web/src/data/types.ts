import type { PresetDef, RepoSummary } from '@reality-twin/ingest';
import type { ParameterSpec } from '@reality-twin/api/shared/parameters';

export type { ParameterSpec };

export type { PresetDef };

/** What the browser knows about one repository (preloaded or looked up): counts and calibration, no PR record. */
export type TwinRepo = RepoSummary;

/** The engine's own line-printer plot of one repository's baseline, made at build time for the landing page. */
export interface HeroPlot {
  /** owner/name of the repository the plot is of. */
  readonly repo: string;
  /** The Run_ID of the plotted baseline run (a run with a plot interval of one week). */
  readonly runId: string;
  /** linePrint output, unchanged. */
  readonly text: string;
}

/** The whole build-time payload behind `virtual:twin-data`. */
export interface TwinData {
  readonly engineVersion: number;
  /** The text of `engine/models/delivery.dyn`. */
  readonly modelText: string;
  readonly parameters: readonly ParameterSpec[];
  /** In code-unit order of `repo`. */
  readonly repos: readonly TwinRepo[];
  /** The landing page's line-printer plot; null when no repository is loaded. */
  readonly hero: HeroPlot | null;
}
