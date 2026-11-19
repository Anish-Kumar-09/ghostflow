// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { linePrint } from '@reality-twin/engine';
import { compare, COMPARE_OUTPUTS, COMPARE_WEEKS } from '@reality-twin/ingest/src/scenarios/compare.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { fixtureModel, fixtureTwin, withVerdict } from '../app.testutil.ts';
import { fixed1 } from '../format.ts';
import { readAt } from '../twin/read-run.ts';
import { runPlotted, runScenario } from '../twin/run-scenario.ts';
import { niceMax } from './LineChart.tsx';
import { ResultsPanel } from './ResultsPanel.tsx';

afterEach(cleanup);

const twin = fixtureTwin();
const model = fixtureModel();
const overrides = { AGSHR: 0.4, TESTGATE: 1 };
const runs = runScenario(twin, model, overrides);
const comparison = compare(runs.baseline, runs.scenario);

function renderResults(repo = twin) {
  return render(<ResultsPanel twin={repo} model={model} runs={runs} comparison={comparison} overrides={overrides} error={null} weeks={13} />);
}

describe('Results charts (criteria 4.1, 4.2)', () => {
  it('draws four charts, each with a title, both Run_IDs and a dashed baseline against a solid scenario', () => {
    renderResults();
    const figures = screen.getAllByRole('figure');
    expect(figures).toHaveLength(4);
    const titles = figures.map((figure) => figure.querySelector('h3')?.textContent);
    expect(titles).toEqual(['Lead time', 'Review queue', 'Merges per week', 'Ghost work']);
    for (const figure of figures) {
      expect(figure.textContent).toContain(runs.baseline.runId);
      expect(figure.textContent).toContain(runs.scenario.runId);
      expect(figure.querySelector('svg[role="img"] path.series.baseline')).not.toBeNull();
      expect(figure.querySelector('svg[role="img"] path.series.scenario')).not.toBeNull();
      expect(figure.querySelector('svg[role="img"] title')?.textContent).toBeTruthy();
    }
  });

  it('gives each chart a table of its plotted points, equal to the engine values at weeks 0 to 13 (merges per week: 1 to 13)', () => {
    renderResults();
    const variables = ['LEADTM', 'REVQ', 'MERGWK', 'GHOST'];
    screen.getAllByRole('figure').forEach((figure, index) => {
      const variable = variables[index] ?? '';
      const first = variable === 'MERGWK' ? 1 : 0;
      const rows = Array.from(figure.querySelectorAll('tbody tr'));
      expect(rows).toHaveLength(14 - first);
      rows.forEach((row, offset) => {
        const week = first + offset;
        expect(row.querySelector('th')?.textContent).toBe(String(week));
        const cells = Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent);
        expect(cells).toEqual([fixed1(readAt(runs.baseline, variable, week)), fixed1(readAt(runs.scenario, variable, week))]);
      });
    });
  });

  it('leaves week 0 out of the merges-per-week chart, says why with the engine values, and brings it back on request', () => {
    renderResults();
    const figure = screen.getAllByRole('figure')[2] as HTMLElement;
    expect(figure.querySelector('h3')?.textContent).toBe('Merges per week');
    expect(figure.querySelectorAll('circle.dot.baseline')).toHaveLength(13);
    expect(figure.querySelectorAll('circle.dot.scenario')).toHaveLength(13);
    const note = figure.querySelector('.week-zero-note') as HTMLElement;
    expect(note.textContent).toContain('Week 0 is left out');
    expect(note.textContent).toContain(fixed1(readAt(runs.baseline, 'MERGWK', 0)));
    expect(note.textContent).toContain(fixed1(readAt(runs.baseline, 'MERGWK', 1)));

    fireEvent.click(within(figure).getByRole('button', { name: 'Show week 0' }));
    expect(figure.querySelectorAll('circle.dot.baseline')).toHaveLength(14);
    expect(figure.querySelectorAll('tbody tr')).toHaveLength(14);
    expect(figure.querySelector('tbody th')?.textContent).toBe('0');
    expect(within(figure).getByRole('button', { name: 'Hide week 0' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(within(figure).getByRole('button', { name: 'Hide week 0' }));
    expect(figure.querySelectorAll('circle.dot.baseline')).toHaveLength(13);
  });

  it('spreads the merges-per-week weeks 1 to 13 over the whole axis and labels it from week 1', () => {
    renderResults();
    const figure = screen.getAllByRole('figure')[2] as HTMLElement;
    const dots = Array.from(figure.querySelectorAll('circle.dot.baseline')).map((dot) => Number(dot.getAttribute('cx')));
    expect(dots[0]).toBe(46);
    expect(dots[dots.length - 1]).toBe(406);
    const ticks = Array.from(figure.querySelectorAll('text.axis-text[text-anchor="middle"]')).map((text) => text.textContent);
    expect(ticks).toEqual(['1', '4', '8', '13', 'week']);
    expect(ticks).not.toContain('0');
    expect(figure.textContent).toContain('by week 1 to 13');
  });

  it('keeps week 0 on every other chart', () => {
    renderResults();
    const figures = screen.getAllByRole('figure');
    for (const index of [0, 1, 3]) {
      expect(figures[index]?.querySelector('.week-zero-note')).toBeNull();
      expect(figures[index]?.querySelectorAll('circle.dot.baseline')).toHaveLength(14);
    }
  });

  it('plots a point at every whole week for both series', () => {
    renderResults();
    const figure = screen.getAllByRole('figure')[0] as HTMLElement;
    expect(figure.querySelectorAll('circle.dot.baseline')).toHaveLength(14);
    expect(figure.querySelectorAll('circle.dot.scenario')).toHaveLength(14);
  });

  it('chooses a round axis limit that is not below the largest value', () => {
    for (const max of [0.03, 0.7, 1, 1.01, 2.4, 4.2, 9.9, 13, 260, 5000]) expect(niceMax(max)).toBeGreaterThanOrEqual(max);
    expect(niceMax(0)).toBe(1);
    expect(niceMax(4.2)).toBe(6);
  });
});

describe('Delta table (criterion 4.3)', () => {
  it('shows the change at weeks 4, 8 and 13 for the five outputs, as compare computed it, with both Run_IDs', () => {
    renderResults();
    const table = screen.getByRole('table', { name: /Scenario minus baseline/ });
    expect(table.textContent).toContain(comparison.aRunId);
    expect(table.textContent).toContain(comparison.bRunId);
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Output', ...COMPARE_WEEKS.map((week) => `Week ${week}`)]);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(COMPARE_OUTPUTS.length);
    rows.forEach((row, index) => {
      const variable = COMPARE_OUTPUTS[index] ?? '';
      const cells = Array.from(row.querySelectorAll('td'));
      COMPARE_WEEKS.forEach((week, column) => {
        const delta = comparison.deltas.find((entry) => entry.week === week && entry.variable === variable);
        if (delta === undefined) throw new Error('missing delta');
        const text = cells[column]?.textContent ?? '';
        const scale = variable === 'RWSHR' ? 100 : 1;
        const show = (value: number) => (variable === 'RWSHR' ? (value * scale).toFixed(1) : fixed1(value));
        expect(text).toContain(`${show(delta.a)} to ${show(delta.b)}`);
        const size = show(Math.abs(delta.delta));
        if (Number.parseFloat(size) === 0) expect(text).toContain('no change');
        else expect(text).toContain(`${delta.delta < 0 ? '\u2212' : '+'}${size}`);
      });
    });
  });
});

describe('Line printer (criterion 4.6)', () => {
  it('shows the engine plot unchanged after the toggle, and not before', () => {
    renderResults();
    expect(document.querySelector('.printer')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Show the 1959 line-printer plot/ }));
    const plotted = runPlotted(twin, model, overrides);
    const texts = Array.from(document.querySelectorAll('.printer pre')).map((pre) => pre.textContent);
    expect(texts).toEqual([linePrint(plotted.scenario, 0), linePrint(plotted.baseline, 0)]);
    expect(document.body.textContent).toContain(plotted.scenario.runId);
    fireEvent.click(screen.getByRole('button', { name: /Hide the 1959 line-printer plot/ }));
    expect(document.querySelector('.printer')).toBeNull();
  });

  it('puts the plot in a keyboard-focusable box of its own, so that a 375 px screen scrolls the box and not the page', () => {
    renderResults();
    fireEvent.click(screen.getByRole('button', { name: /Show the 1959 line-printer plot/ }));
    const box = document.querySelector('.printer') as HTMLElement;
    expect(box.getAttribute('tabindex')).toBe('0');
    expect(box.getAttribute('role')).toBe('region');
    expect(box.getAttribute('aria-label')).toMatch(/Line-printer plot/);
  });
});

describe('Results header (criterion 2.5)', () => {
  it('repeats a does-not verdict', () => {
    renderResults(withVerdict(twin, 'does-not'));
    const header = screen.getByRole('heading', { name: 'Baseline compared with the scenario' }).closest('section') as HTMLElement;
    expect(within(header).getByText(/did not beat a naive forecast on the last 13 weeks/)).toBeTruthy();
  });

  it('shows the engine error above the last results', () => {
    render(<ResultsPanel twin={twin} model={model} runs={runs} comparison={comparison} overrides={overrides} error="Run_Error: bad." weeks={13} />);
    expect(screen.getByRole('alert').textContent).toContain('Run_Error: bad.');
  });
});
