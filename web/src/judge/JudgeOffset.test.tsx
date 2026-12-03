// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureData, fixtureModel, fixtureTwin } from '../app.testutil.ts';
import { JudgeMode } from './JudgeMode.tsx';

let height = 123;
let notify: (() => void) | null = null;
let disconnected = false;

beforeEach(() => {
  height = 123;
  notify = null;
  disconnected = false;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { height: this.classList.contains('judge-guide') ? height : 0, width: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe() {}
      disconnect() {
        disconnected = true;
      }
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderJudge(step = 3) {
  return render(
    <JudgeMode
      twin={fixtureTwin()}
      repos={fixtureData().repos}
      model={fixtureModel()}
      parameters={fixtureData().parameters}
      hero={fixtureData().hero}
      step={step}
      onStep={() => {}}
      onExit={() => {}}
      navigate={() => {}}
    />,
  );
}

describe('the banner height that judge targets scroll below', () => {
  it('writes the measured height of the guide as --judge-banner-h on the judge element', () => {
    const { container } = renderJudge();
    const root = container.querySelector('.judge') as HTMLElement;
    expect(root.style.getPropertyValue('--judge-banner-h')).toBe('123px');
  });

  it('follows the guide when its height changes, as it does with the width and the step text', () => {
    const { container } = renderJudge();
    const root = container.querySelector('.judge') as HTMLElement;
    height = 247;
    notify?.();
    expect(root.style.getPropertyValue('--judge-banner-h')).toBe('247px');
  });

  it('stops observing when the tour closes', () => {
    renderJudge().unmount();
    expect(disconnected).toBe(true);
  });

  it('gives each step a target with a heading for the page to scroll to', () => {
    for (const [step, target] of [
      [1, 'hero'],
      [2, 'hero'],
      [3, 'program-editor'],
      [4, 'whatif'],
      [5, 'ghost-tile'],
    ] as const) {
      const { container, unmount } = renderJudge(step);
      const element = container.querySelector(`#${target}`);
      expect(element?.getAttribute('tabindex')).toBe('-1');
      expect(container.ownerDocument.getElementById(element?.getAttribute('aria-labelledby') ?? '')).not.toBeNull();
      unmount();
    }
  });
});
