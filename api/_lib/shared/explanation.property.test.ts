import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { renderTemplate, validateExplanation, type Fact, type FactRole } from './explanation.ts';

const HORIZON = 13;

const arbDisplay = fc.oneof(
  fc.double({ min: -1_000_000, max: 1_000_000, noNaN: true }).map((value) => value.toFixed(1)),
  fc.double({ min: 0, max: 1000, noNaN: true }).map((value) => `${value.toFixed(0)}%`),
);

const arbRole = fc.constantFrom<FactRole>('baseline', 'scenario', 'delta', 'gate-off', 'gate-on', 'calibration');
const arbVariable = fc.constantFrom(
  'LEADTM',
  'REVQ',
  'MERGWK',
  'GHOST',
  'RWSHR',
  'OTHER',
);

/** 1 to 25 facts with ids F1.., any variable, role, value, unit and week. */
const arbFacts = fc
  .array(
    fc.record({
      role: arbRole,
      runId: fc.stringMatching(/^[0-9a-f]{12}$/),
      variable: arbVariable,
      week: fc.option(fc.integer({ min: 0, max: 38 }), { nil: null }),
      value: fc.double({ noNaN: true }),
      display: arbDisplay,
      unit: fc.constantFrom('weeks', 'PRs', 'PRs/week', '%', ''),
    }),
    { minLength: 1, maxLength: 25 },
  )
  .map((rows): Fact[] => rows.map((row, index) => ({ id: `F${index + 1}`, ...row })));

/** A number token followed (after an optional unit word) by its marker, in a rendered text. */
const CITED = /(-?\d+(?:[.,]\d+)*%?)(\s*(?:[A-Za-z]+(?:\/[A-Za-z]+)*)?\s*\{(F\d+)\})/g;

describe('Property 1: the template always passes the validator', () => {
  // Feature: twin-app, Property 1: The template always passes the validator
  it('passes for any generated facts has 3 sentences and cites at most 5 facts', () => {
    fc.assert(
      fc.property(arbFacts, (facts) => {
        const text = renderTemplate(facts);
        expect(validateExplanation(text, facts, HORIZON)).toEqual({ ok: true });
        const sentences = text.split(/[.!?]+(?=\s|$)/).filter((part) => part.trim().length > 0);
        expect(sentences).toHaveLength(3);
        expect((text.match(/\{F\d+\}/g) ?? []).length).toBeLessThanOrEqual(5);
      }),
      { numRuns: 200 },
    );
  });
});

describe('Property 2: a number that is not a fact is rejected', () => {
  // Feature: twin-app, Property 2: A number that is not a fact is rejected
  const arbToken = fc.stringMatching(/^-?\d{1,4}(\.\d{1,2})?%?$/);

  it('fails when a cited number is replaced by a number that is not the fact display', () => {
    fc.assert(
      fc.property(arbFacts, arbToken, fc.nat(), (facts, token, pick) => {
        const text = renderTemplate(facts);
        const cited = [...text.matchAll(CITED)];
        fc.pre(cited.length > 0);
        const target = cited[pick % cited.length];
        if (target === undefined) return;
        const fact = facts.find((candidate) => candidate.id === target[3]);
        fc.pre(fact !== undefined && token !== fact.display);
        const start = target.index ?? 0;
        const changed = text.slice(0, start) + token + text.slice(start + (target[1] ?? '').length);
        expect(validateExplanation(changed, facts, HORIZON)).toMatchObject({ ok: false });
      }),
      { numRuns: 200 },
    );
  });

  it('fails when a number loses its marker', () => {
    fc.assert(
      fc.property(arbFacts, fc.nat(), (facts, pick) => {
        const text = renderTemplate(facts);
        const cited = [...text.matchAll(CITED)];
        fc.pre(cited.length > 0);
        const target = cited[pick % cited.length];
        if (target === undefined) return;
        const start = target.index ?? 0;
        const end = start + target[0].length;
        // Keep the number and its unit word, drop only the marker.
        const marker = target[2] ?? '';
        const kept = marker.slice(0, marker.lastIndexOf('{')).trimEnd();
        const changed = `${text.slice(0, start)}${target[1] ?? ''}${kept === '' ? '' : ` ${kept.trim()}`}${text.slice(end)}`;
        expect(validateExplanation(changed, facts, HORIZON)).toMatchObject({ ok: false });
      }),
      { numRuns: 200 },
    );
  });
});
