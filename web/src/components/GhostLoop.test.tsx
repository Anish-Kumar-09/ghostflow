// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureModel, fixtureTwin } from '../app.testutil.ts';
import { fixed1 } from '../format.ts';
import { ghostLanes, type GhostLane } from '../twin/ghost-lanes.ts';
import { ghostPlan } from '../twin/ghosts.ts';
import { readWeekMean } from '../twin/read-run.ts';
import { PIPELINE_LAST_WEEK, runScenario } from '../twin/run-scenario.ts';
import { GhostLoop } from './GhostLoop.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const twin = fixtureTwin();
const model = fixtureModel();
const forty = runScenario(twin, model, { AGSHR: 0.4 });
const gated = runScenario(twin, model, { AGSHR: 0.4, TESTGATE: 1 });
const baseline = forty.baseline;

const ONE: readonly GhostLane[] = [{ key: 'a', label: 'Today', run: baseline }];
const TWO: readonly GhostLane[] = [...ONE, { key: 'b', label: 'Forty', run: forty.scenario }];
const THREE: readonly GhostLane[] = [...TWO, { key: 'c', label: 'Forty and a gate', run: gated.scenario }];

const lanesOf = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('.ghost-lane'));
const slider = (): HTMLInputElement => screen.getByRole('slider', { name: 'Ghost-work week' }) as HTMLInputElement;
const setWeek = (week: number) => fireEvent.change(slider(), { target: { value: String(week) } });

/** `matchMedia` as a browser answers it for a user who asks for less motion. */
function preferReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    (query: string) => ({ matches: reduce && query.includes('prefers-reduced-motion'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }),
  );
}

describe('GhostLoop lanes (criteria 4.4, 4.5)', () => {
  it('draws one lane for each run, one to three, each headed by its label', () => {
    for (const lanes of [ONE, TWO, THREE]) {
      cleanup();
      render(<GhostLoop lanes={lanes} />);
      expect(lanesOf()).toHaveLength(lanes.length);
      expect(lanesOf().map((lane) => lane.querySelector('h4')?.textContent)).toEqual(lanes.map((lane) => lane.label));
      expect(lanesOf().map((lane) => lane.getAttribute('data-run-id'))).toEqual(lanes.map((lane) => lane.run.runId));
    }
  });

  it('draws round(REWK * 1) ghosts in each lane at every week, from the engine value at that week', () => {
    render(<GhostLoop lanes={THREE} />);
    let sawGhosts = false;
    for (let week = 0; week <= PIPELINE_LAST_WEEK; week++) {
      setWeek(week);
      lanesOf().forEach((lane, index) => {
        const run = THREE[index]?.run;
        if (run === undefined) throw new Error('missing run');
        const rate = readWeekMean(run, 'REWK', week);
        const expected = ghostPlan(rate).length;
        expect(lane.querySelectorAll('.ghost')).toHaveLength(expected);
        expect(lane.getAttribute('data-ghosts')).toBe(String(expected));
        expect(expected).toBe(Math.round(rate));
        if (expected > 0) sawGhosts = true;
      });
    }
    expect(sawGhosts).toBe(true);
  });

  it('says the week, the REWK value with its source, and the count in text, so the motion adds nothing', () => {
    render(<GhostLoop lanes={TWO} />);
    setWeek(5);
    lanesOf().forEach((lane, index) => {
      const run = TWO[index]?.run;
      if (run === undefined) throw new Error('missing run');
      const rate = readWeekMean(run, 'REWK', 5);
      const text = lane.querySelector('.ghost-text')?.textContent ?? '';
      expect(text).toContain('Week 5');
      expect(text).toContain(`${fixed1(rate)} PRs/week`);
      expect(text).toMatch(new RegExp(`${ghostPlan(rate).length === 1 ? '1 ghost' : `${ghostPlan(rate).length} ghosts`}`));
      const tag = lane.querySelector('.tag');
      expect(tag?.textContent).toContain('REWK');
      expect(tag?.textContent).toContain('wk 5');
      expect(tag?.textContent).toContain(run.runId);
    });
  });

  it('starts at the last complete week, and the week control spans weeks 0 to that week', () => {
    render(<GhostLoop lanes={ONE} />);
    expect(slider().min).toBe('0');
    expect(slider().max).toBe(String(PIPELINE_LAST_WEEK));
    expect(slider().value).toBe(String(PIPELINE_LAST_WEEK));
    expect(lanesOf()[0]?.textContent).toContain(`Week ${PIPELINE_LAST_WEEK}`);
  });

  it('draws the same plan for the same rate, in every lane and on every render', () => {
    const same: readonly GhostLane[] = [
      { key: 'a', label: 'Today', run: baseline },
      { key: 'b', label: 'Again', run: baseline },
    ];
    render(<GhostLoop lanes={same} />);
    const [first, second] = lanesOf();
    const positions = (lane: HTMLElement | undefined) => Array.from(lane?.querySelectorAll('.ghost') ?? []).map((ghost) => ghost.getAttribute('transform'));
    expect(positions(first)).toEqual(positions(second));
  });

  it('gives a lane no ghost, and says so, when the rework rate rounds to nothing', () => {
    render(<GhostLoop lanes={ONE} />);
    setWeek(0);
    const rate = readWeekMean(baseline, 'REWK', 0);
    const lane = lanesOf()[0] as HTMLElement;
    expect(lane.querySelectorAll('.ghost')).toHaveLength(Math.round(rate));
    if (Math.round(rate) === 0) expect(lane.textContent).toContain('0 ghosts');
  });
});

describe('GhostLoop ghost lanes of a pair of runs', () => {
  it('has no lane of its own for a Scenario that is the Baseline run', () => {
    expect(ghostLanes({ baseline, scenario: baseline }).map((lane) => lane.label)).toEqual(['Today']);
    expect(ghostLanes(forty).map((lane) => lane.label)).toEqual(['Today', 'Your scenario']);
    expect(ghostLanes(gated, 'With the gate', [{ key: 'e', label: 'Forty', run: forty.scenario }]).map((lane) => lane.label)).toEqual(['Today', 'Forty', 'With the gate']);
  });
});

describe('GhostLoop motion (criterion 8.3)', () => {
  it('moves the ghosts by default and stops the animation class on pause, and starts it again on play', () => {
    preferReducedMotion(false);
    render(<GhostLoop lanes={TWO} />);
    expect(document.querySelectorAll('.ghost-lane.is-moving')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Pause the ghosts' }));
    expect(document.querySelectorAll('.is-moving')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Pause the ghosts' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play the ghosts' }));
    expect(document.querySelectorAll('.ghost-lane.is-moving')).toHaveLength(2);
  });

  it('gives each ghost a fixed delay from its place, so that the ghosts are spread along the loop', () => {
    preferReducedMotion(false);
    render(<GhostLoop lanes={ONE} />);
    const ghosts = Array.from(document.querySelectorAll<SVGGElement>('.ghost'));
    const delays = ghosts.map((ghost) => ghost.style.animationDelay);
    expect(new Set(delays).size).toBe(ghosts.length);
    for (const ghost of ghosts) expect(ghost.style.animationDuration).toBe('18s');
  });

  it('sets no animation class while the user prefers reduced motion, and the week control still changes the ghosts', () => {
    preferReducedMotion(true);
    render(<GhostLoop lanes={THREE} />);
    expect(document.querySelectorAll('.is-moving')).toHaveLength(0);
    for (const ghost of Array.from(document.querySelectorAll<SVGGElement>('.ghost'))) expect(ghost.style.animationDelay).toBe('');
    expect(screen.queryByRole('button', { name: /ghosts/ })).toBeNull();
    expect(document.body.textContent).toContain('stay still');
    const counts: number[] = [];
    for (let week = 0; week <= PIPELINE_LAST_WEEK; week++) {
      setWeek(week);
      expect(document.querySelectorAll('.is-moving')).toHaveLength(0);
      counts.push(lanesOf().reduce((total, lane) => total + lane.querySelectorAll('.ghost').length, 0));
    }
    expect(new Set(counts).size).toBeGreaterThan(1);
  });
});

describe('GhostLoop controls (criterion 8.3)', () => {
  it('names every control, uses native controls that a keyboard reaches, and keeps the picture out of the reading order', () => {
    preferReducedMotion(false);
    render(<GhostLoop lanes={THREE} />);
    const section = screen.getByRole('region', { name: /Ghost work moving back to the Backlog/ });
    const pause = within(section).getByRole('button', { name: 'Pause the ghosts' });
    const week = within(section).getByRole('slider', { name: 'Ghost-work week' });
    for (const control of [pause, week]) {
      expect(control.getAttribute('tabindex')).not.toBe('-1');
      control.focus();
      expect(document.activeElement).toBe(control);
    }
    expect(pause.tagName).toBe('BUTTON');
    expect(week.tagName).toBe('INPUT');
    expect(week.getAttribute('aria-valuetext')).toBe(`Week ${PIPELINE_LAST_WEEK} of ${PIPELINE_LAST_WEEK}`);
    for (const svg of Array.from(section.querySelectorAll('svg'))) expect(svg.getAttribute('aria-hidden')).toBe('true');
  });
});
