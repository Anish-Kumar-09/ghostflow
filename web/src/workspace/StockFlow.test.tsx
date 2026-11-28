// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureData, fixtureModel, fixtureTwin } from '../app.testutil.ts';
import { ELEMENT_IDS } from '../twin/card-map.ts';
import { calibratedControls } from '../twin/controls.ts';
import { deckOf } from '../twin/deck.ts';
import { ghostPlan } from '../twin/ghosts.ts';
import { readAt, readWeekMean } from '../twin/read-run.ts';
import { PIPELINE_LAST_WEEK, runScenario } from '../twin/run-scenario.ts';
import { ActiveContext, type Active } from './active.ts';
import { ELEMENTS, LOOP_PATH, pointOnLoop } from './flow-layout.ts';
import { ProgramEditor } from './ProgramEditor.tsx';
import { StockFlow, readoutOf } from './StockFlow.tsx';


afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const flowCss = readFileSync(join(import.meta.dirname, '../styles/flow.css'), 'utf8');
const programCss = readFileSync(join(import.meta.dirname, '../styles/program.css'), 'utf8');
const model = fixtureModel();
const twin = fixtureTwin();
const cards = deckOf(model);
const calibrated = calibratedControls(twin);
const runs = runScenario(twin, model, { AGSHR: 0.4, TESTGATE: 1 });

function preferReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function Linked() {
  const [active, setActive] = useState<Active>(null);
  return (
    <ActiveContext.Provider value={{ active, setActive }}>
      <StockFlow baseline={runs.baseline} scenario={runs.scenario} mode="scenario" />
      <ProgramEditor
        cards={cards}
        parameters={fixtureData().parameters}
        controls={calibrated}
        calibrated={calibrated}
        changedBy={{}}
        repo={twin.repo}
        onChange={() => undefined}
        onReset={() => undefined}
      />
    </ActiveContext.Provider>
  );
}

describe('StockFlow Elements (criterion 5.1)', () => {
  it('names only variables that the checked model has, and has one Element for each id', () => {
    const defined = new Set([...model.variables.map((entry) => entry.name), ...model.constants.map((entry) => entry.name)]);
    for (const element of ELEMENTS) expect(defined.has(element.name), element.name).toBe(true);
    expect(ELEMENTS.map((element) => element.id).sort()).toEqual([...ELEMENT_IDS].sort());
  });

  it('shows each Element with its DYNAMO name and both Run_IDs in its text for a screen reader', () => {
    const { container } = render(<StockFlow baseline={runs.baseline} scenario={runs.scenario} mode="scenario" />);
    for (const element of ELEMENTS) {
      const group = container.querySelector(`[data-element="${element.id}"]`);
      expect(group, element.id).not.toBeNull();
      expect(group?.getAttribute('tabindex')).toBe('0');
      const label = group?.getAttribute('aria-label') ?? '';
      expect(label.startsWith(element.name)).toBe(true);
      expect(label).toContain(runs.baseline.runId.slice(0, 8));
      expect(label).toContain(runs.scenario.runId.slice(0, 8));
    }
  });

  it('reads a box with readAt and a valve with the mean of its last whole week', () => {
    const backlog = ELEMENTS.find((element) => element.id === 'BACKLOG')!;
    const start = ELEMENTS.find((element) => element.id === 'START')!;
    expect(readoutOf(backlog, 'scenario', runs.baseline, runs.scenario)).toMatchObject({
      from: readAt(runs.baseline, 'BACKLOG', 13),
      to: readAt(runs.scenario, 'BACKLOG', 13),
    });
    expect(readoutOf(start, 'scenario', runs.baseline, runs.scenario)).toMatchObject({
      from: readWeekMean(runs.baseline, 'START', PIPELINE_LAST_WEEK),
      to: readWeekMean(runs.scenario, 'START', PIPELINE_LAST_WEEK),
    });
  });

  it('in hero mode shows the baseline at week 0 and week 13, and no valve value', () => {
    const review = ELEMENTS.find((element) => element.id === 'REVIEW')!;
    const merge = ELEMENTS.find((element) => element.id === 'MERGE')!;
    expect(readoutOf(review, 'hero', runs.baseline, runs.baseline)).toMatchObject({
      from: readAt(runs.baseline, 'REVIEW', 0),
      to: readAt(runs.baseline, 'REVIEW', 13),
    });
    expect(readoutOf(merge, 'hero', runs.baseline, runs.baseline)).toBeNull();
  });
});

describe('cross highlight (criterion 5.2)', () => {
  it('lights the Elements of a card when the card is focused, and the cards of an Element when it is focused', () => {
    const { container } = render(<Linked />);
    expect(container.querySelectorAll('.is-lit')).toHaveLength(0);
    const chip = container.querySelector<HTMLElement>('[data-lever="REVIEWERS"]')!;
    fireEvent.focus(chip);
    expect(container.querySelector('[data-element="START"]')?.classList.contains('is-lit')).toBe(true);
    fireEvent.blur(chip);
    expect(container.querySelectorAll('.is-lit')).toHaveLength(0);

    fireEvent.focus(container.querySelector('[data-element="START"]')!);
    const lit = [...container.querySelectorAll('.card-item .is-lit')].map((row) => row.closest('.card-item')?.getAttribute('data-card'));
    expect(lit).toContain('REVIEWERS');
    expect(lit).toContain('START');
    expect(lit).not.toContain('GHOST');
  });

  it('draws a highlight as an outline, not only a colour', () => {
    expect(flowCss).toMatch(/\.flow-el\.is-lit\s*\{[^}]*outline:/);
    expect(programCss).toMatch(/\.ln\.is-lit\s*\{[^}]*outline:/);
  });
});

describe('ghosts on the loop (criterion 5.3)', () => {
  it('has as many scenario ghosts as ghostPlan gives for the REWK rate of the last week, and the baseline quieter', () => {
    preferReducedMotion(false);
    const { container } = render(<StockFlow baseline={runs.baseline} scenario={runs.scenario} mode="scenario" />);
    const scenario = ghostPlan(readWeekMean(runs.scenario, 'REWK', PIPELINE_LAST_WEEK)).length;
    const baseline = ghostPlan(readWeekMean(runs.baseline, 'REWK', PIPELINE_LAST_WEEK)).length;
    expect(container.querySelectorAll('.flow-ghost.scenario')).toHaveLength(scenario);
    expect(container.querySelectorAll('.flow-ghost.baseline')).toHaveLength(baseline);
    expect(container.querySelector('.ghost-set.scenario')?.getAttribute('data-ghosts')).toBe(String(scenario));
  });

  it('moves the ghosts only when the user has not asked for less motion', () => {
    preferReducedMotion(false);
    const moving = render(<StockFlow baseline={runs.baseline} scenario={runs.scenario} mode="scenario" />);
    expect(moving.container.querySelectorAll('.flow-ghost.is-moving').length).toBeGreaterThan(0);
    cleanup();
    preferReducedMotion(true);
    const still = render(<StockFlow baseline={runs.baseline} scenario={runs.scenario} mode="scenario" />);
    expect(still.container.querySelectorAll('.flow-ghost.is-moving')).toHaveLength(0);
    expect(still.container.querySelectorAll('.flow-ghost[transform]').length).toBeGreaterThan(0);
  });

  it('places a ghost at phase 0 on MERGED and at phase 1 on BACKLOG, along the same path as the CSS', () => {
    expect(pointOnLoop(0)).toEqual({ x: 667, y: 130 });
    expect(pointOnLoop(1)).toEqual({ x: 163, y: 134 });
    expect(LOOP_PATH).toBe('M667 130V218H163V134');
    expect(flowCss).toContain(`path('${LOOP_PATH}')`);
  });
});
