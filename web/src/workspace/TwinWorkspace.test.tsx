// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureData, fixtureModel, withVerdict } from '../app.testutil.ts';
import type { TwinRepo } from '../data/types.ts';
import type { TwinView } from '../router.ts';
import { presetSentence } from '../twin/preset-sentence.ts';
import { verdictLabel, verdictWords } from '../twin/verdict.ts';
import { viewForKey } from './Tabs.tsx';
import { TRUST_PURPOSE } from './TrustPanel.tsx';
import { OPENING_PRESET, TwinWorkspace } from './TwinWorkspace.tsx';

afterEach(cleanup);

const data = fixtureData();
const model = fixtureModel();

function show(twin: TwinRepo, view: TwinView = 'scenario', onView: (view: TwinView) => void = () => undefined) {
  return render(
    <TwinWorkspace twin={twin} model={model} parameters={data.parameters} view={view} onView={onView} onHome={() => undefined} aiEnabled={false} />,
  );
}

function panel(name: 'Scenario' | 'Trust'): HTMLElement {
  return screen.getByRole('tabpanel', { name });
}

function textOf(selector: string): string {
  return document.querySelector(selector)?.textContent ?? '';
}

describe('TwinWorkspace (task 8.1)', () => {
  it('opens on the visible-difference scenario with a non-zero change in the tiles, on every recorded repository', () => {
    expect(data.repos.length).toBeGreaterThan(0);
    for (const twin of data.repos) {
      const preset = twin.presets.find((entry) => entry.id === OPENING_PRESET);
      expect(preset).toBeDefined();
      const view = show(twin);
      expect(screen.getByRole('button', { name: presetSentence(preset!) }).getAttribute('aria-pressed')).toBe('true');
      const values = [...document.querySelectorAll('.tiles .tile-value')].map((element) => element.textContent ?? '');
      expect(values).toHaveLength(3);
      expect(values.some((value) => /[1-9]/.test(value))).toBe(true);
      expect(textOf('.whatif-result')).toMatch(/Rewrote \d DYNAMO card/);
      view.unmount();
    }
  });

  it('moves between the tabs with Left, Right, Home and End and keeps one tab in the tab order', () => {
    const onView = vi.fn();
    const twin = data.repos[0]!;
    const view = show(twin, 'scenario', onView);
    const scenarioTab = screen.getByRole('tab', { name: 'Scenario' });
    const trustTab = screen.getByRole('tab', { name: 'Trust' });
    expect(scenarioTab.getAttribute('aria-selected')).toBe('true');
    expect(scenarioTab.getAttribute('tabindex')).toBe('0');
    expect(trustTab.getAttribute('tabindex')).toBe('-1');
    expect(scenarioTab.getAttribute('aria-controls')).toBe(panel('Scenario').id);

    fireEvent.keyDown(scenarioTab, { key: 'ArrowRight' });
    fireEvent.keyDown(scenarioTab, { key: 'End' });
    fireEvent.keyDown(scenarioTab, { key: 'ArrowLeft' });
    expect(onView.mock.calls).toEqual([['trust'], ['trust'], ['trust']]);
    fireEvent.keyDown(scenarioTab, { key: 'Home' });
    expect(onView).toHaveBeenCalledTimes(3);

    view.rerender(
      <TwinWorkspace twin={twin} model={model} parameters={data.parameters} view="trust" onView={onView} onHome={() => undefined} aiEnabled={false} />,
    );
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Trust' }), { key: 'Home' });
    expect(onView).toHaveBeenLastCalledWith('scenario');
    expect(viewForKey('trust', 'ArrowRight')).toBe('scenario');
    expect(viewForKey('scenario', 'Enter')).toBeNull();
  });

  it('states the verdict only in the slim note on the Scenario tab, and on the Trust tab', () => {
    for (const verdict of ['beats-baseline', 'does-not'] as const) {
      const twin = withVerdict(data.repos[0]!, verdict);
      const view = show(twin);
      const scenario = panel('Scenario');
      const label = verdictLabel(twin.calibration).toLowerCase();
      const note = scenario.querySelector('.slim-note') as HTMLElement;
      expect(note.textContent).toContain('Policy lab, not a forecaster.');
      expect(note.textContent?.toLowerCase()).toContain(label);
      expect(within(note).getByRole('link', { name: 'Trust' }).getAttribute('href')).toContain('?view=trust');
      expect(scenario.textContent?.toLowerCase().split(label)).toHaveLength(2);
      expect(scenario.textContent).not.toContain(verdictWords(twin.calibration));
      view.unmount();

      show(twin, 'trust');
      expect(panel('Trust').textContent).toContain(verdictWords(twin.calibration));
      cleanup();
    }
  });

  it('starts the Trust tab with the purpose sentence, before the calibration card', () => {
    show(data.repos[0]!, 'trust');
    const trust = panel('Trust');
    const first = trust.querySelector('p');
    expect(first?.textContent).toBe(TRUST_PURPOSE);
    const card = trust.querySelector('#calibration') as HTMLElement;
    expect(first!.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('updates the tiles, the probes and the explanation together when a chip changes', () => {
    show(data.repos[0]!);
    const before = { tiles: textOf('.tiles'), probes: textOf('.probes'), suggests: textOf('.suggests'), flow: textOf('.stockflow') };
    const chip = screen.getByRole('spinbutton', { name: /^REVIEWERS/ });
    fireEvent.keyDown(chip, { key: 'PageUp' });
    expect(textOf('.tiles')).not.toBe(before.tiles);
    expect(textOf('.probes')).not.toBe(before.probes);
    expect(textOf('.suggests')).not.toBe(before.suggests);
    expect(textOf('.stockflow')).not.toBe(before.flow);
    expect(textOf('[data-card="REVIEWERS"] .ln-note')).toContain('you changed this');
  });

  it('opens on the baseline with no changed card when no preset is asked for', () => {
    const twin = data.repos[0]!;
    render(
      <TwinWorkspace twin={twin} model={model} parameters={data.parameters} view="scenario" onView={() => undefined} onHome={() => undefined} aiEnabled={false} initialPresetId={null} />,
    );
    expect(document.querySelectorAll('.diff-old')).toHaveLength(0);
    expect(document.querySelectorAll('.sentence[aria-pressed="true"]')).toHaveLength(0);
    expect(textOf('#ghost-tile')).not.toContain('without the test gate');
  });
});
