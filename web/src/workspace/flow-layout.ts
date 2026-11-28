import type { ElementId } from '../twin/card-map.ts';

/** The drawing space of the stock and flow diagram, in SVG user units. */
export const VIEW = { width: 800, height: 292 } as const;

/** The path the rework loop follows: out of MERGED, along the bottom, up into BACKLOG (ghost work moving back upstream). */
export const LOOP_PATH = 'M667 130V218H163V134';

const LOOP_SEGMENTS: readonly { readonly from: readonly [number, number]; readonly to: readonly [number, number] }[] = [
  { from: [667, 130], to: [667, 218] },
  { from: [667, 218], to: [163, 218] },
  { from: [163, 218], to: [163, 134] },
];

const LOOP_LENGTH = LOOP_SEGMENTS.reduce((sum, { from, to }) => sum + Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]), 0);

/** The point of the loop at `phase` (0 at MERGED, 1 at BACKLOG). The CSS motion path of `flow.css` follows `LOOP_PATH`. */
export function pointOnLoop(phase: number): { readonly x: number; readonly y: number } {
  let left = Math.min(1, Math.max(0, phase)) * LOOP_LENGTH;
  for (const { from, to } of LOOP_SEGMENTS) {
    const length = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
    if (left <= length) {
      const t = length === 0 ? 0 : left / length;
      return { x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t };
    }
    left -= length;
  }
  return { x: 163, y: 134 };
}

export type ElementKind = 'stock' | 'valve' | 'drain';

export interface ElementSpec {
  readonly id: ElementId;
  readonly kind: ElementKind;
  /** The DYNAMO variable the Element is: its name is drawn on it. */
  readonly name: string;
  /** What the thing is, in the words of the mockup. */
  readonly sub: string;
  /** The unit shown after a value. */
  readonly unit: string;
  /** The box that is outlined when the Element is lit or focused. */
  readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/** The nine Elements. Each id is a variable of the checked model (a test reads the model to prove it). */
export const ELEMENTS: readonly ElementSpec[] = [
  { id: 'ARRIVE', kind: 'valve', name: 'ARRIVE', sub: 'new PRs opened / wk', unit: '/wk', box: { x: 8, y: 72, w: 84, h: 78 } },
  { id: 'BACKLOG', kind: 'stock', name: 'BACKLOG', sub: 'PRs waiting to start', unit: 'PRs', box: { x: 84, y: 54, w: 158, h: 80 } },
  { id: 'START', kind: 'valve', name: 'START', sub: 'started / wk', unit: '/wk', box: { x: 246, y: 48, w: 74, h: 84 } },
  { id: 'REVIEW', kind: 'stock', name: 'REVIEW', sub: 'PRs in review', unit: 'PRs', box: { x: 326, y: 54, w: 168, h: 80 } },
  { id: 'MERGE', kind: 'valve', name: 'MERGE', sub: 'merged / wk', unit: '/wk', box: { x: 500, y: 48, w: 80, h: 84 } },
  { id: 'MERGED', kind: 'stock', name: 'MERGED', sub: 'shipped, cumulative', unit: 'PRs', box: { x: 588, y: 54, w: 158, h: 80 } },
  { id: 'ABANDR', kind: 'drain', name: 'ABANDR', sub: 'abandoned / wk', unit: '/wk', box: { x: 392, y: 136, w: 90, h: 46 } },
  { id: 'REWK', kind: 'valve', name: 'REWK', sub: 'merged PRs coming back as fixes (ghost work)', unit: '/wk', box: { x: 330, y: 184, w: 170, h: 70 } },
  { id: 'GHOST', kind: 'stock', name: 'GHOST', sub: 'rework accumulated', unit: 'PRs', box: { x: 34, y: 232, w: 198, h: 54 } },
];

/** The place of the value line of each Element, so the drawing code holds no coordinates of its own for text. */
export const VALUE_AT: Readonly<Record<ElementId, { readonly x: number; readonly y: number; readonly anchor: 'start' | 'middle' }>> = {
  ARRIVE: { x: 14, y: 141, anchor: 'start' },
  BACKLOG: { x: 100, y: 119, anchor: 'start' },
  START: { x: 283, y: 124, anchor: 'middle' },
  REVIEW: { x: 342, y: 119, anchor: 'start' },
  MERGE: { x: 540, y: 124, anchor: 'middle' },
  MERGED: { x: 604, y: 119, anchor: 'start' },
  ABANDR: { x: 418, y: 172, anchor: 'start' },
  REWK: { x: 415, y: 258, anchor: 'middle' },
  GHOST: { x: 48, y: 272, anchor: 'start' },
};

/** The line of words under the value of a valve (the stocks and the loop carry theirs inside their own drawing). */
export const SUB_AT: Readonly<Partial<Record<ElementId, number>>> = { ARRIVE: 153, START: 136, MERGE: 136 };
