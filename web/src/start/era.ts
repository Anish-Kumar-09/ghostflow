/** The two ends of the Era_Slider: the year DYNAMO first ran, and today. */
export const ERA_FIRST = 1959;
export const ERA_LAST = 2026;

/**
 * Where the crossfade starts and ends. The Printout is whole at 1959 and gone from `PRINTOUT_GONE`; the diagram is absent
 * until `DIAGRAM_FROM` and whole at 2026. The two bands overlap, so a year in between shows both with the weight shifting
 * (criterion 1.5) and no year shows neither.
 */
export const PRINTOUT_GONE = 1995;
export const DIAGRAM_FROM = 1980;

export type EraName = '1959' | 'between' | '2026';

export interface EraStage {
  /** The whole year, inside 1959..2026. */
  readonly year: number;
  /** Weight of the line-printer plot, 0 to 1. */
  readonly printout: number;
  /** Weight of the live diagram, 0 to 1. */
  readonly diagram: number;
  /** Weight of the lines from the card tokens to the diagram, 0 to 1. They lift off as the diagram appears. */
  readonly tokens: number;
  /** The value of `data-era` on the Hero. */
  readonly name: EraName;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** The whole year inside the slider's range. */
export function clampYear(year: number): number {
  if (!Number.isFinite(year)) return ERA_LAST;
  return Math.min(ERA_LAST, Math.max(ERA_FIRST, Math.round(year)));
}

/** The weights of the Hero at a year. Pure. */
export function eraStage(input: number): EraStage {
  const year = clampYear(input);
  const printout = clamp01((PRINTOUT_GONE - year) / (PRINTOUT_GONE - ERA_FIRST));
  const diagram = clamp01((year - DIAGRAM_FROM) / (ERA_LAST - DIAGRAM_FROM));
  const name: EraName = year === ERA_FIRST ? '1959' : year === ERA_LAST ? '2026' : 'between';
  return { year, printout, diagram, tokens: diagram, name };
}

/** The slider's `aria-valuetext`: the year and what the Hero shows at it. */
export function eraText(input: number): string {
  const { year, printout, diagram } = eraStage(input);
  if (diagram === 0) return `${year}, line-printer plot`;
  if (printout === 0) return `${year}, live diagram`;
  return `${year}, line-printer plot fading into the live diagram`;
}
