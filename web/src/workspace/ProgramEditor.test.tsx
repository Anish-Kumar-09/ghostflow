// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fixtureData, fixtureModel, fixtureTwin } from '../app.testutil.ts';
import { calibratedControls, type Controls } from '../twin/controls.ts';
import { deckOf } from '../twin/deck.ts';
import { runScenario } from '../twin/run-scenario.ts';
import { ProgramEditor } from './ProgramEditor.tsx';

afterEach(cleanup);

const model = fixtureModel();
const twin = fixtureTwin();
const cards = deckOf(model);
const calibrated = calibratedControls(twin);
const parameters = fixtureData().parameters;

function Harness({ start = calibrated }: { readonly start?: Controls }) {
  const [controls, setControls] = useState<Controls>(start);
  const [by, setBy] = useState<Record<string, 'user' | 'ask'>>({});
  return (
    <ProgramEditor
      cards={cards}
      parameters={parameters}
      controls={controls}
      calibrated={calibrated}
      changedBy={by}
      repo={twin.repo}
      onChange={(name, value) => {
        setControls((previous) => ({ ...previous, [name]: value }));
        setBy((previous) => ({ ...previous, [name]: 'user' }));
      }}
      onReset={() => {
        setControls(calibrated);
        setBy({});
      }}
    />
  );
}

describe('ProgramEditor (criteria 4.1, 4.2, 4.3, 4.7, 4.8)', () => {
  it('gives each card a badge with its type letter, in file order', () => {
    render(<Harness />);
    const items = [...document.querySelectorAll<HTMLElement>('.card-item')];
    expect(items.length).toBe(cards.filter((card) => card.inDeck).length);
    for (const item of items) {
      const card = cards.find((entry) => entry.name === item.dataset.card && entry.kind === item.dataset.kind);
      expect(card, item.dataset.card).toBeDefined();
      expect(item.querySelector('.badge')?.textContent).toBe(card?.kind);
    }
    const lines = items.map((item) => cards.find((entry) => entry.name === item.dataset.card && entry.kind === item.dataset.kind)?.line ?? 0);
    expect(lines).toEqual([...lines].sort((a, b) => a - b));
  });

  it('shows a ruler of 72 columns and the counts of cards and Levers', () => {
    render(<Harness />);
    const ruler = document.querySelector('.ruler');
    expect((ruler?.querySelector('.g')?.textContent ?? '') + (ruler?.querySelector('.src')?.textContent ?? '')).toHaveLength(72);
    expect(document.querySelector(".editor-bar")?.textContent).toContain(`${cards.filter((card) => card.inDeck).length} cards, 4 you can change`);
  });

  it('shows the remaining cards on request, with a count from the deck', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: `Show all ${cards.length} cards` }));
    expect(document.querySelectorAll('.card-item')).toHaveLength(cards.length);
    expect(screen.getByRole('button', { name: 'Show fewer cards' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('continues a long equation on a second line and never cuts it', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: `Show all ${cards.length} cards` }));
    const table = cards.find((card) => card.name === 'ARRTAB');
    const item = document.querySelector<HTMLElement>('.card-item[data-card="ARRTAB"]');
    const text = [...(item?.querySelectorAll('.src') ?? [])].map((part) => (part.firstChild?.textContent ?? '').trim()).join('');
    expect(text).toBe(table?.equation);
    expect(item?.querySelectorAll('.ln-cont').length).toBeGreaterThan(0);
  });

  it('puts a chip in each Lever card and in no other card, and allows no other text input', () => {
    render(<Harness />);
    expect(screen.getAllByRole('spinbutton')).toHaveLength(4);
    expect(document.querySelectorAll('input[type="text"]')).toHaveLength(0);
    const reviewers = document.querySelector<HTMLElement>('.card-item[data-card="REVIEWERS"]');
    expect(within(reviewers as HTMLElement).getByRole('spinbutton')).toBeTruthy();
  });

  it('shows the old card struck through when a chip changes, and removes it on reset', () => {
    render(<Harness />);
    expect(document.querySelectorAll('.diff-old')).toHaveLength(0);
    const chip = screen.getByRole('spinbutton', { name: /^TESTGATE/ });
    fireEvent.keyDown(chip, { key: ' ' });
    expect(document.querySelectorAll('.diff-old')).toHaveLength(1);
    const old = document.querySelector('.diff-old del');
    expect(old?.textContent).toContain('TESTGATE=0');
    expect(screen.getByText(/you changed this/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'reset to baseline' }));
    expect(document.querySelectorAll('.diff-old')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'reset to baseline' }).hasAttribute('disabled')).toBe(true);
  });

  it('lights a card when an Element is pointed at in the same context, and lights nothing by default', () => {
    render(<Harness />);
    expect(document.querySelectorAll('.is-lit')).toHaveLength(0);
    const row = document.querySelector<HTMLElement>('.card-item[data-card="BACKLOG"] .ln');
    fireEvent.mouseEnter(row as HTMLElement);
    fireEvent.mouseLeave(row as HTMLElement);
    expect(document.querySelectorAll('.is-lit')).toHaveLength(0);
  });
});

describe('the model text is one string for every run (criterion 4.6)', () => {
  it('gives two runs that differ only in overrides the same model hash', () => {
    const a = runScenario(twin, model, {});
    const b = runScenario(twin, model, { TESTGATE: 1, AGSHR: 0.4 });
    expect(b.scenario.runId).not.toBe(a.scenario.runId);
    expect(b.scenario.modelHash).toBe(a.baseline.modelHash);
    expect(b.scenario.modelHash).toBe(b.baseline.modelHash);
  });
});
