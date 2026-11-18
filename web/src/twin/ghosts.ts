/**
 * The plan of the ghost-work picture: how many ghosts a lane holds and where each one starts on the loop that leads from
 * Merged back to the Backlog. It is pure. The count comes only from the engine's `REWK` rate, the positions only from the
 * index of a ghost, and nothing is random, so a picture can be reproduced and tested (twin-app design, Property 4).
 */

/** One ghost for each PR per week of rework, at the same scale in every lane (criterion 4.5). */
export const GHOSTS_PER_PR_WEEK = 1;

/** Seconds one ghost takes to drift from Merged to the Backlog. Slow on purpose: the picture is a quiet background to the text. */
export const GHOST_LOOP_SECONDS = 18;

/** The drawing space of one lane, in SVG user units. The picture scales to the width of its box. */
export const LOOP = {
  width: 600,
  height: 100,
  /** Where the loop leaves Merged (right) and where it arrives at the Backlog (left). */
  startX: 540,
  endX: 60,
  baseY: 70,
  /** How high the middle of the arc rises above the two ends. */
  rise: 52,
  /** The largest sideways spread of a ghost off the arc, so that ghosts do not file in a perfect line. */
  spread: 7,
} as const;

/** The point of the arc at `phase` (0 at Merged, 1 at the Backlog). The CSS keyframes of `ghosts.css` follow the same arc. */
export function pointAt(phase: number): { readonly x: number; readonly y: number } {
  const x = LOOP.startX + (LOOP.endX - LOOP.startX) * phase;
  const y = LOOP.baseY - 4 * LOOP.rise * phase * (1 - phase);
  return { x, y };
}

export interface PlannedGhost {
  /** Position in the lane, from 0. */
  readonly index: number;
  /** How far along the loop the ghost is when the picture is still, from 0 (Merged) up to, not including, 1 (Backlog). */
  readonly phase: number;
  /** The place on the arc at `phase`, with `lift` already added to `y`. */
  readonly x: number;
  readonly y: number;
  /** The vertical offset of this ghost from the arc, in user units. */
  readonly lift: number;
}

const GOLDEN = 0.6180339887498949;

const round2 = (value: number): number => Math.round(value * 100) / 100;
const round4 = (value: number): number => Math.round(value * 10000) / 10000;

/**
 * The ghosts for a rework rate in PRs per week: `round(rate * scale)` of them, spaced evenly along the loop in index
 * order, each lifted off the arc by a fixed amount taken from its index. A rate of 0, a negative rate or a rate that is not
 * a finite number gives no ghost. Equal arguments give equal plans.
 */
export function ghostPlan(rate: number, scale: number = GHOSTS_PER_PR_WEEK): readonly PlannedGhost[] {
  const wanted = Number.isFinite(rate) && Number.isFinite(scale) ? Math.round(rate * scale) : 0;
  const count = Math.max(0, wanted);
  const ghosts: PlannedGhost[] = [];
  for (let index = 0; index < count; index++) {
    const phase = index / count;
    const lift = round2(((index * GOLDEN) % 1 - 0.5) * 2 * LOOP.spread);
    const point = pointAt(phase);
    ghosts.push({ index, phase: round4(phase), x: round2(point.x), y: round2(point.y + lift), lift });
  }
  return ghosts;
}
