// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { linePrint } from '@reality-twin/engine';
import { compare } from '@reality-twin/ingest/src/scenarios/compare.ts';
import { fixtureModel, fixtureTwin } from '../app.testutil.ts';
import { fixed1, fixed2, signed1 } from '../format.ts';
import { deckOf } from '../twin/deck.ts';
import { readAt, readWeekMean } from '../twin/read-run.ts';
import { PIPELINE_LAST_WEEK, runPlotted, runScenario } from '../twin/run-scenario.ts';
import { LiveProbes } from './LiveProbes.tsx';
import { printedName } from '../twin/printed-name.ts';
import { ResultTiles, gateEffect } from './ResultTiles.tsx';
import { ReviewChart } from './ReviewChart.tsx';

afterEach(cleanup);

const model = fixtureModel();
const twin = fixtureTwin();
const overrides = { AGSHR: 0.4, TESTGATE: 1 } as const;
const runs = runScenario(twin, model, overrides);
const comparison = compare(runs.baseline, runs.scenario);

describe('ReviewChart (criterion 5.4)', () => {
  it('plots REVQ and switches to the engine line printer, unchanged', () => {
    render(<ReviewChart twin={twin} model={model} runs={runs} overrides={overrides} />);
    expect(screen.getByRole('img', { name: /^Review queue/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Modern' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '1959 line printer' }));
    const plotted = runPlotted(twin, model, overrides);
    const texts = [...document.querySelectorAll('.printer pre')].map((pre) => pre.textContent);
    expect(texts).toEqual([linePrint(plotted.scenario, 0), linePrint(plotted.baseline, 0)].map(printedName));
    expect(screen.getByRole('button', { name: '1959 line printer' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('ResultTiles (criterion 5.5)', () => {
  it('shows lead time in weeks and the review queue as the compare delta with the values it is between', () => {
    const { container } = render(<ResultTiles runs={runs} comparison={comparison} gate={gateEffect(twin, model, runs, comparison, overrides)} />);
    const row = (variable: string) => comparison.deltas.find((entry) => entry.week === 13 && entry.variable === variable)!;
    const tiles = [...container.querySelectorAll('.tile')];
    expect(tiles[0]?.querySelector('.tile-value')?.textContent).toContain(signed1(row('LEADTM').delta));
    expect(tiles[0]?.querySelector('.tile-value')?.textContent).toContain('weeks');
    expect(tiles[0]?.textContent).toContain(fixed2(readAt(runs.baseline, 'LEADTM', 13)));
    expect(tiles[1]?.querySelector('.tile-value')?.textContent).toContain(signed1(row('REVQ').delta));
    expect(tiles[1]?.textContent).toContain(fixed1(readAt(runs.scenario, 'REVQ', 13)));
    expect(tiles[0]?.textContent).toContain('LEADTM');
    expect(tiles[2]?.textContent).toContain('GHOST');
  });

  it('gives the ghost work with the gate off and on from a third run with the other gate value', () => {
    const effect = gateEffect(twin, model, runs, comparison, overrides)!;
    const off = runScenario(twin, model, { ...overrides, TESTGATE: 0 }).scenario;
    expect(effect.on.runId).toBe(runs.scenario.runId);
    expect(effect.off.runId).toBe(off.runId);
    expect(effect.off.runId).not.toBe(effect.on.runId);
    expect(effect.off.delta).toBe(compare(runs.baseline, off).deltas.find((d) => d.week === 13 && d.variable === 'GHOST')!.delta);
    const { container } = render(<ResultTiles runs={runs} comparison={comparison} gate={gateEffect(twin, model, runs, comparison, overrides)} />);
    const tile = container.querySelector('.ghost-tile')!;
    expect(tile.querySelector('.tile-value')?.textContent).toContain(`${signed1(effect.off.delta)} \u2192 ${signed1(effect.on.delta)}`);
    expect(tile.textContent).toContain(effect.off.runId.slice(0, 8));
  });

  it('uses the gate on as the third run when the scenario has it off', () => {
    const noGate = runScenario(twin, model, { AGSHR: 0.4 });
    const effect = gateEffect(twin, model, noGate, compare(noGate.baseline, noGate.scenario), { AGSHR: 0.4 })!;
    expect(effect.off.runId).toBe(noGate.scenario.runId);
    expect(effect.on.runId).not.toBe(noGate.scenario.runId);
  });
});

describe('LiveProbes (criterion 5.6)', () => {
  it('lists REVTIM, CAPAC, START and GHOST with the type letter of their cards and week-13 values', () => {
    const { container } = render(<LiveProbes cards={deckOf(model)} baseline={runs.baseline} scenario={runs.scenario} />);
    const rows = [...container.querySelectorAll('.probe')];
    expect(rows.map((row) => row.querySelector('.probe-name')?.textContent)).toEqual(['REVTIM.K', 'CAPAC.K', 'START.KL', 'GHOST.K']);
    expect(rows.map((row) => row.querySelector('.badge')?.textContent)).toEqual(['A', 'A', 'R', 'L']);
    expect(rows[0]?.querySelector('.probe-to')?.textContent).toContain(fixed1(readAt(runs.scenario, 'REVTIM', 13)));
    expect(rows[2]?.querySelector('.probe-from')?.textContent).toBe(fixed1(readWeekMean(runs.baseline, 'START', PIPELINE_LAST_WEEK)));
  });

  it('gives each sparkline a text alternative with the first and last values of both runs', () => {
    render(<LiveProbes cards={deckOf(model)} baseline={runs.baseline} scenario={runs.scenario} />);
    const sparks = screen.getAllByRole('img');
    expect(sparks).toHaveLength(4);
    const ghost = sparks[3]?.getAttribute('aria-label') ?? '';
    expect(ghost).toContain('GHOST');
    expect(ghost).toContain(`baseline ${fixed1(readAt(runs.baseline, 'GHOST', 0))} to ${fixed1(readAt(runs.baseline, 'GHOST', 13))}`);
    expect(ghost).toContain(`scenario ${fixed1(readAt(runs.scenario, 'GHOST', 0))} to ${fixed1(readAt(runs.scenario, 'GHOST', 13))}`);
  });
});
