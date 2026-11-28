import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ExplanationPart } from '@reality-twin/api/shared/explanation';
import { CALIBRATION_CARD } from './card-map.ts';
import { fixtureModel } from './fixture.testutil.ts';
import { numberCitations } from './footnotes.ts';

const model = fixtureModel();

function citation(factId: string, variable = 'REVQ', week: number | null = 13): ExplanationPart {
  return { text: factId, factId, runId: `run-${factId}`, variable, week };
}

describe('numberCitations (criterion 6.5)', () => {
  it('numbers the Facts from 1 in order of first use and reuses the number of a repeated Fact', () => {
    const { parts, notes } = numberCitations(
      [{ text: 'a ' }, citation('F7'), { text: ' b ' }, citation('F2'), { text: ' c ' }, citation('F7')],
      model,
    );
    expect(parts).toEqual([{ text: 'a ' }, { n: 1 }, { text: ' b ' }, { n: 2 }, { text: ' c ' }, { n: 1 }]);
    expect(notes.map((note) => [note.n, note.factId])).toEqual([[1, 'F7'], [2, 'F2']]);
  });

  it('names the card of a model variable and the calibration file for a calibration Fact', () => {
    const { notes } = numberCitations(
      [citation('F1', 'GHOST'), citation('F2', 'HOLDOUT_MERGES_MAPE', null)],
      model,
    );
    expect(notes[0]).toMatchObject({ card: 'GHOST', runId: 'run-F1', variable: 'GHOST', week: 13 });
    expect(notes[1]).toMatchObject({ card: CALIBRATION_CARD, week: null });
  });

  it('gives no notes for text with no citation', () => {
    expect(numberCitations([{ text: 'Plain text.' }], model)).toEqual({ parts: [{ text: 'Plain text.' }], notes: [] });
    expect(numberCitations([], model)).toEqual({ parts: [], notes: [] });
  });

  // Feature: resurrection-ui, Property 3: Citation numbers are consecutive from 1 in order of first use
  it('Property 3: the numbers are exactly 1..n in order of first appearance', () => {
    const part = fc.oneof(
      fc.string({ maxLength: 8 }).map((text): ExplanationPart => ({ text })),
      fc.integer({ min: 1, max: 6 }).map((i) => citation(`F${i}`)),
    );
    fc.assert(
      fc.property(fc.array(part, { maxLength: 30 }), (input) => {
        const { parts, notes } = numberCitations(input, model);
        const distinct: string[] = [];
        for (const p of input) if ('factId' in p && !distinct.includes(p.factId)) distinct.push(p.factId);
        expect(notes.map((note) => note.n)).toEqual(distinct.map((_, index) => index + 1));
        expect(notes.map((note) => note.factId)).toEqual(distinct);
        expect(parts).toHaveLength(input.length);
        input.forEach((p, index) => {
          const out = parts[index];
          if ('factId' in p) expect(out).toEqual({ n: distinct.indexOf(p.factId) + 1 });
          else expect(out).toEqual({ text: p.text });
        });
      }),
      { numRuns: 200 },
    );
  });
});