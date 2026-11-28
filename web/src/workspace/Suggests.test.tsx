// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { compare } from '@reality-twin/ingest/src/scenarios/compare.ts';
import { renderClosing, renderTemplate, validateExplanation, type Fact } from '@reality-twin/api/shared/explanation';
import { afterEach, describe, expect, it } from 'vitest';
import type { FetchFn } from '../api-client.ts';
import { fixtureModel, fixtureTwin } from '../app.testutil.ts';
import { buildFacts, FACT_WEEK } from '../twin/facts.ts';
import { runScenario } from '../twin/run-scenario.ts';
import { ActiveContext, type Active } from './active.ts';
import { Suggests, footnoteText } from './Suggests.tsx';

afterEach(cleanup);

const twin = fixtureTwin();
const model = fixtureModel();
const { baseline, scenario } = runScenario(twin, model, { AGSHR: 0.4, TESTGATE: 1 });
const facts: Fact[] = buildFacts(baseline, scenario, twin.calibration, compare(baseline, scenario));
const verdict = twin.calibration.verdict;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const failing: FetchFn = () => Promise.reject(new TypeError('offline'));

function fact(variable: string, role: Fact['role']): Fact {
  const found = facts.find((entry) => entry.variable === variable && entry.role === role);
  if (found === undefined) throw new Error(`no fact ${variable} ${role}`);
  return found;
}

/** A model text that is valid: its own three sentences, then the closing sentence of requirement 5.6. */
function modelText(leadTime: string): string {
  const lead = fact('LEADTM', 'scenario');
  const base = fact('LEADTM', 'baseline');
  const queue = fact('REVQ', 'scenario');
  return [
    `The twin suggests lead time at week 13 is ${leadTime} weeks {${lead.id}} compared with ${base.display} weeks {${base.id}} in the baseline.`,
    `The review queue holds ${queue.display} PRs {${queue.id}} in the scenario.`,
    'Read these as a comparison of scenarios.',
    renderClosing(facts, { verdict }),
  ].join(' ');
}

function renderPanel(props: { ai: boolean | null; fetchFn?: FetchFn }) {
  return render(<Suggests facts={facts} verdict={verdict} model={model} horizon={FACT_WEEK} delayMs={0} {...props} />);
}

describe('Suggests (criteria 6.5, 6.6)', () => {
  it('shows numbered notes after the numbers, labels the text as templated, and holds no chip or brace', () => {
    const { container } = renderPanel({ ai: false });
    const text = container.querySelector('.explanation-text') as HTMLElement;
    expect(container.querySelector('.source-label')?.getAttribute('data-source')).toBe('template');
    expect(container.querySelector('.source-label')?.textContent).toContain('Templated');
    const refs = Array.from(text.querySelectorAll('sup.fn-ref a'));
    expect(refs.length).toBeGreaterThanOrEqual(5);
    expect(text.querySelectorAll('.tag')).toHaveLength(0);
    const lead = fact('LEADTM', 'scenario');
    expect(text.textContent).toContain(lead.display);
    expect(text.textContent).not.toContain('{F');
    expect(text.textContent).not.toContain('will happen');
  });

  it('numbers the notes from 1 in order of first use, one for each Fact, each naming a card or the calibration file, the run and the week', () => {
    const { container } = renderPanel({ ai: false });
    const items = Array.from(container.querySelectorAll('.footnote'));
    expect(items.length).toBeGreaterThanOrEqual(5);
    expect(items.map((item) => item.querySelector('.fn-n')?.textContent)).toEqual(items.map((_, index) => String(index + 1)));
    const lead = fact('LEADTM', 'scenario');
    expect(items.some((item) => item.textContent?.includes('LEADTM card') === true && item.textContent.includes(`week ${FACT_WEEK}`) && item.textContent.includes(lead.runId.slice(0, 8)))).toBe(true);
    expect(items.some((item) => item.textContent?.includes('calibration file') === true)).toBe(true);
    const used = new Set(Array.from(container.querySelectorAll('sup.fn-ref a')).map((link) => link.textContent));
    expect(used.size).toBe(items.length);
  });

  it('names the card in a note line', () => {
    expect(footnoteText({ n: 1, factId: 'F1', card: 'REVQ', runId: 'abcdef0123456789', variable: 'REVQ', week: 13 })).toBe('REVQ card · run abcdef01 · week 13');
    expect(footnoteText({ n: 2, factId: 'F2', card: 'calibration file', runId: 'abcdef0123456789', variable: 'X', week: null })).toBe('calibration file · run abcdef01');
  });

  it('highlights the card of a note when the note is focused', () => {
    let seen: Active = null;
    function Probe() {
      const [active, setActive] = useState<Active>(null);
      seen = active;
      return (
        <ActiveContext.Provider value={{ active, setActive }}>
          <Suggests facts={facts} verdict={verdict} model={model} horizon={FACT_WEEK} ai={false} />
        </ActiveContext.Provider>
      );
    }
    const { container } = render(<Probe />);
    const note = Array.from(container.querySelectorAll<HTMLElement>('.footnote')).find((item) => item.textContent?.includes('LEADTM card') === true)!;
    fireEvent.focus(note);
    expect(seen).toEqual({ kind: 'card', id: 'LEADTM' });
    fireEvent.blur(note);
    expect(seen).toBeNull();
  });

  it('shows no number that is not the display text of a fact', () => {
    const { container } = renderPanel({ ai: false });
    const clone = container.querySelector('.explanation-text')?.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('sup').forEach((mark) => mark.remove());
    const shown = clone.textContent ?? '';
    const displays = new Set(facts.map((entry) => entry.display));
    for (const token of shown.match(/-?\d+(?:\.\d+)?%?/g) ?? []) expect(displays.has(token) || token === String(FACT_WEEK)).toBe(true);
  });
  it('ends on the verdict and the holdout error whatever the verdict is', () => {
    for (const kind of ['beats-baseline', 'does-not'] as const) {
      const { container } = render(<Suggests facts={facts} verdict={kind} model={model} horizon={FACT_WEEK} ai={false} />);
      const text = container.querySelector('.explanation-text')?.textContent ?? '';
      expect(text).toContain('On the holdout weeks the twin had not seen');
      expect(text).toContain(kind === 'does-not' ? 'did not beat a naive forecast' : 'beat a naive forecast');
      cleanup();
    }
  });

  it('keeps the template when the function cannot be reached', async () => {
    const { container } = renderPanel({ ai: true, fetchFn: failing });
    await waitFor(() => expect(container.textContent).toContain('The model did not answer'));
    expect(container.querySelector('.source-label')?.getAttribute('data-source')).toBe('template');
  });

  it('keeps the template when the reply carries an invented number', async () => {
    const fetchFn: FetchFn = () => Promise.resolve(json({ source: 'ai', text: modelText('99.9') }));
    const { container } = renderPanel({ ai: true, fetchFn });
    await waitFor(() => expect(container.textContent).toContain('failed the number check in the browser'));
    expect(container.querySelector('.source-label')?.getAttribute('data-source')).toBe('template');
    expect(container.querySelector('.explanation-text')?.textContent).not.toContain('99.9');
  });

  it('re-checks a valid model reply and shows it, labelled as written by the model and checked', async () => {
    const lead = fact('LEADTM', 'scenario');
    const text = modelText(lead.display);
    expect(validateExplanation(text, facts, FACT_WEEK)).toEqual({ ok: true });
    const fetchFn: FetchFn = () => Promise.resolve(json({ source: 'ai', text }));
    const { container } = renderPanel({ ai: true, fetchFn });
    await waitFor(() => expect(container.querySelector('.source-label')?.getAttribute('data-source')).toBe('ai'));
    expect(container.querySelector('.source-label')?.textContent).toContain('checked');
    expect(container.textContent).toContain('The twin suggests lead time at week 13');
  });

  it('shows the template with the reason when the function itself fell back', async () => {
    const fetchFn: FetchFn = () => Promise.resolve(json({ source: 'template', text: renderTemplate(facts, { verdict }), reason: 'timeout' }));
    const { container } = renderPanel({ ai: true, fetchFn });
    await waitFor(() => expect(container.textContent).toContain('(timeout)'));
    expect(container.querySelector('.source-label')?.getAttribute('data-source')).toBe('template');
  });

  it('makes no request when AI is not available', () => {
    let calls = 0;
    const fetchFn: FetchFn = () => {
      calls += 1;
      return Promise.resolve(json({}));
    };
    renderPanel({ ai: false, fetchFn });
    renderPanel({ ai: null, fetchFn });
    expect(calls).toBe(0);
    expect(screen.getAllByText(/Templated from the run data/)).toHaveLength(2);
  });
});
