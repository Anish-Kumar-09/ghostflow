// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PARAMETERS, parameterNamed } from '@reality-twin/api/shared/parameters';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureData, fixtureModel, fixtureTwin } from '../app.testutil.ts';
import type { TwinRepo } from '../data/types.ts';
import { formatControl, leverRange } from '../twin/controls.ts';
import { runScenario } from '../twin/run-scenario.ts';
import { ScenarioLab } from './ScenarioLab.tsx';
import { ScenarioWorkspace } from './ScenarioWorkspace.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Replaces the global `fetch`. A handler that throws or rejects is a function that cannot be reached. */
function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const spy = vi.fn((url: string, init?: RequestInit) => Promise.resolve().then(() => handler(url, init)));
  vi.stubGlobal('fetch', spy);
  return spy;
}

const offline = () => stubFetch(() => Promise.reject(new TypeError('offline')));

function renderWorkspace(twin: TwinRepo = fixtureTwin()) {
  return render(<ScenarioWorkspace twin={twin} model={fixtureModel()} parameters={fixtureData().parameters} />);
}

function control(name: string): HTMLElement {
  const spec = parameterNamed(name);
  if (spec === undefined) throw new Error(name);
  const row = screen.getByLabelText(spec.label).closest('.control');
  if (row === null) throw new Error(`no control row for ${name}`);
  return row as HTMLElement;
}

const shownValue = (name: string): string => control(name).querySelector('.control-value')?.textContent ?? '';

describe('Scenario lab (criteria 3.1, 3.2, 3.3)', () => {
  const twin = fixtureTwin();
  const model = fixtureModel();

  it('offers the four presets and one control for each Scenario_Constant with its calibrated value beside it', () => {
    offline();
    renderWorkspace();
    expect(twin.presets).toHaveLength(4);
    for (const preset of twin.presets) expect(screen.getByRole('button', { name: preset.label })).toBeTruthy();
    for (const spec of PARAMETERS) {
      const row = control(spec.name);
      expect(row.textContent).toContain(`Calibrated: ${formatControl(spec, twin.calibration.constants[spec.name] ?? (spec.name === 'PRCAP' ? 1 : 0))}`);
      const range = leverRange(spec, twin.calibration.constants as Record<string, number>);
      expect(row.textContent).toContain(`Range ${range.min} to ${range.max}`);
    }
  });

  for (const preset of fixtureTwin().presets) {
    it(`sets the controls and runs the preset "${preset.label}"`, () => {
      offline();
      renderWorkspace();
      fireEvent.click(screen.getByRole('button', { name: preset.label }));
      for (const [name, value] of Object.entries(preset.overrides)) {
        const spec = parameterNamed(name);
        if (spec === undefined) throw new Error(name);
        expect(shownValue(name)).toBe(formatControl(spec, value));
      }
      expect(screen.getByRole('button', { name: preset.label }).getAttribute('aria-pressed')).toBe('true');
      const { scenario } = runScenario(twin, model, preset.overrides);
      expect(document.body.textContent).toContain(scenario.runId);
    });
  }

  it('runs with no changes as the baseline and shows both Run_IDs', () => {
    offline();
    renderWorkspace();
    const { baseline, scenario } = runScenario(twin, model, {});
    expect(scenario.runId).toBe(baseline.runId);
    expect(document.body.textContent).toContain(baseline.runId);
    expect(screen.getByText(/has the baseline's Run_ID/)).toBeTruthy();
  });

  it('gives each slider the range, step and whole-number rule of the parameter list, and cannot be set outside it', () => {
    offline();
    renderWorkspace();
    for (const spec of PARAMETERS.filter((parameter) => !(parameter.integer && parameter.max === 1))) {
      const input = screen.getByLabelText(spec.label) as HTMLInputElement;
      const range = leverRange(spec, twin.calibration.constants as Record<string, number>);
      expect(input.type).toBe('range');
      expect([input.min, input.max, input.step]).toEqual([String(range.min), String(range.max), String(spec.step)]);
      fireEvent.change(input, { target: { value: String(range.max + 10) } });
      expect(Number(input.value)).toBeLessThanOrEqual(range.max);
    }
    const gate = screen.getByLabelText(/Test gate before merge/) as HTMLInputElement;
    expect(gate.type).toBe('checkbox');
    fireEvent.click(gate);
    expect(shownValue('TESTGATE')).toBe('On');
  });

  it('never passes a value outside the range to its handler', () => {
    const onChange = vi.fn();
    const onProblem = vi.fn();
    const calibrated = { AGSHR: 0.1, REVIEWERS: 6, PRCAP: 1, TESTGATE: 0 };
    render(
      <ScenarioLab
        parameters={fixtureData().parameters}
        presets={twin.presets}
        controls={calibrated}
        calibrated={calibrated}
        problem={null}
        onPreset={() => undefined}
        onChange={onChange}
        onProblem={onProblem}
        onReset={() => undefined}
      />,
    );
    fireEvent.change(screen.getByLabelText('People who review'), { target: { value: '99' } });
    fireEvent.change(screen.getByLabelText('People who review'), { target: { value: '12' } });
    for (const [, value] of onChange.mock.calls as [string, number][]) expect(value).toBeLessThanOrEqual(12);
    expect(onChange).toHaveBeenLastCalledWith('REVIEWERS', 12);
  });

  it('resets every control to the calibrated values', () => {
    offline();
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: twin.presets[1]?.label ?? '' }));
    expect(shownValue('TESTGATE')).toBe('On');
    fireEvent.click(screen.getByRole('button', { name: 'Reset to the calibrated values' }));
    expect(shownValue('TESTGATE')).toBe('Off');
    expect(shownValue('AGSHR')).toBe(formatControl(parameterNamed('AGSHR')!, twin.calibration.constants.AGSHR ?? 0));
  });

  it('keeps the control and names the constant when a preset needs a value the lever does not accept', () => {
    offline();
    const big = 1500;
    const real: TwinRepo = {
      ...twin,
      calibration: { ...twin.calibration, constants: { ...twin.calibration.constants, REVIEWERS: big } },
      presets: twin.presets.map((preset) => (preset.id === 'agents-40-more-reviewers' ? { ...preset, overrides: { AGSHR: 0.4, REVIEWERS: big + 1 } } : preset)),
    };
    renderWorkspace(real);
    expect((screen.getByLabelText('People who review') as HTMLInputElement).disabled).toBe(true);
    expect(control('REVIEWERS').textContent).toContain('outside this range');
    fireEvent.click(screen.getByRole('button', { name: real.presets[2]?.label ?? '' }));
    expect(document.body.textContent).toContain('REVIEWERS');
    expect(document.body.textContent).toContain('was not applied');
    expect(shownValue('AGSHR')).not.toBe('40%');
  });
});

describe('Ask a what-if (criteria 3.5, 3.6)', () => {
  const twin = fixtureTwin();
  const model = fixtureModel();

  it('is replaced by a no-AI notice when the function cannot be reached, and the presets still work', async () => {
    offline();
    renderWorkspace();
    expect(await screen.findByText(/AI is not configured here/)).toBeTruthy();
    expect(screen.queryByLabelText('Ask a what-if')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: twin.presets[1]?.label ?? '' }));
    expect(shownValue('TESTGATE')).toBe('On');
    expect(document.body.textContent).toContain(runScenario(twin, model, twin.presets[1]?.overrides ?? {}).scenario.runId);
  });

  it('sets the controls to the validated overrides and says what was understood and what was rejected', async () => {
    const calls: string[] = [];
    stubFetch((url, init) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url === '/api/interpret' && init?.method === 'POST') {
        return json({
          status: 'ok',
          overrides: { AGSHR: 0.4, TESTGATE: 1 },
          rejected: [{ name: 'COFFEE', reason: 'COFFEE is not a lever the twin has' }],
          understood: 'Share of PRs written by agents is set to 0.4; Test gate before merge (0 = none, 1 = gate) is set to 1.',
        });
      }
      if (url === '/api/interpret') return json({ ai: true });
      return json({ error: 'no explain' }, 500);
    });
    renderWorkspace();
    const box = await screen.findByLabelText('Ask a what-if');
    fireEvent.change(box, { target: { value: 'agents write 40% and add a test gate, and free coffee' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run it' }));
    expect(await screen.findByText(/Understood:/)).toBeTruthy();
    expect(shownValue('AGSHR')).toBe('40%');
    expect(shownValue('TESTGATE')).toBe('On');
    const result = document.querySelector('.ask-result') as HTMLElement;
    expect(result.textContent).toContain('Share of PRs written by agents is set to 0.4');
    expect(result.textContent).toContain('Not applied');
    expect(within(result).getByText(/COFFEE is not a lever the twin has/)).toBeTruthy();
    expect(document.body.textContent).toContain(runScenario(twin, model, { AGSHR: 0.4, TESTGATE: 1 }).scenario.runId);
    expect(calls).toContain('POST /api/interpret');
  });

  it('says the what-if could not be read when the function answers unparseable, and changes no control', async () => {
    stubFetch((url, init) =>
      url === '/api/interpret' && init?.method === 'POST' ? json({ status: 'unparseable', reason: 'The reply has no JSON object.' }) : url === '/api/interpret' ? json({ ai: true }) : json({}, 500),
    );
    renderWorkspace();
    fireEvent.change(await screen.findByLabelText('Ask a what-if'), { target: { value: 'make it better' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run it' }));
    await waitFor(() => expect(document.body.textContent).toContain('could not read that as a what-if'));
    expect(shownValue('TESTGATE')).toBe('Off');
  });
});
