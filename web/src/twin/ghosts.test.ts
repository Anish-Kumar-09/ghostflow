import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GHOSTS_PER_PR_WEEK, LOOP, ghostPlan, pointAt } from './ghosts.ts';

describe('ghostPlan (criterion 4.5)', () => {
  it('holds round(rate * scale) ghosts', () => {
    for (const rate of [0.4, 0.5, 1, 2.49, 2.5, 3.2, 17.6, 200]) {
      expect(ghostPlan(rate).length).toBe(Math.round(rate * GHOSTS_PER_PR_WEEK));
      expect(ghostPlan(rate, 2).length).toBe(Math.round(rate * 2));
    }
  });

  it('draws no ghost for a rate of 0, and none for a rate that is negative or not a number', () => {
    expect(ghostPlan(0)).toEqual([]);
    expect(ghostPlan(0.3)).toEqual([]);
    expect(ghostPlan(-4)).toEqual([]);
    expect(ghostPlan(Number.NaN)).toEqual([]);
    expect(ghostPlan(Number.POSITIVE_INFINITY)).toEqual([]);
  });

  it('gives equal plans for equal arguments', () => {
    expect(ghostPlan(7.3)).toEqual(ghostPlan(7.3));
    expect(ghostPlan(7.3, 2)).toEqual(ghostPlan(7.3, 2));
  });

  it('spaces the ghosts evenly along the loop, from Merged up to but not including the Backlog', () => {
    const plan = ghostPlan(4);
    expect(plan.map((ghost) => ghost.phase)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(plan.map((ghost) => ghost.index)).toEqual([0, 1, 2, 3]);
    for (const ghost of ghostPlan(37)) {
      expect(ghost.phase).toBeGreaterThanOrEqual(0);
      expect(ghost.phase).toBeLessThan(1);
    }
  });

  it('keeps every ghost inside its lane and within the spread of the arc', () => {
    for (const ghost of ghostPlan(60)) {
      const arc = pointAt(ghost.phase);
      expect(Math.abs(ghost.lift)).toBeLessThanOrEqual(LOOP.spread);
      expect(ghost.x).toBeGreaterThanOrEqual(LOOP.endX - 0.01);
      expect(ghost.x).toBeLessThanOrEqual(LOOP.startX + 0.01);
      expect(ghost.y).toBeGreaterThanOrEqual(0);
      expect(ghost.y).toBeLessThanOrEqual(LOOP.height);
      expect(Math.abs(ghost.y - arc.y - ghost.lift)).toBeLessThan(0.02);
    }
  });
});

describe('the arc and its keyframes', () => {
  it('leaves Merged on the right and arrives at the Backlog on the left', () => {
    expect(pointAt(0)).toEqual({ x: LOOP.startX, y: LOOP.baseY });
    expect(pointAt(1)).toEqual({ x: LOOP.endX, y: LOOP.baseY });
    expect(pointAt(0.5).y).toBe(LOOP.baseY - LOOP.rise);
  });

  it('is the arc that the CSS keyframes follow, at every tenth of the way', () => {
    const css = readFileSync(new URL('../styles/ghosts.css', import.meta.url), 'utf8');
    const body = /@keyframes ghost-drift \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    for (let tenth = 0; tenth <= 10; tenth++) {
      const { x, y } = pointAt(tenth / 10);
      const frame = new RegExp(`${tenth * 10}%\\s*\\{[^}]*translate\\(([-\\d.]+)px,\\s*calc\\(([-\\d.]+)px`).exec(body);
      expect(frame, `keyframe at ${tenth * 10}%`).not.toBeNull();
      expect(Number(frame?.[1])).toBeCloseTo(x, 2);
      expect(Number(frame?.[2])).toBeCloseTo(y, 2);
    }
  });
});
