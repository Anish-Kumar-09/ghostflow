import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PARAMETERS } from '@reality-twin/api/shared/parameters';
import { CALIBRATION_CARD, ELEMENT_IDS, ELEMENT_OF_CARD, IN_DECK, cardOfVariable, cardsOfElement } from './card-map.ts';
import { calibratedControls, changedOverrides, leverRange } from './controls.ts';
import { CARD_COLUMNS, cardRows, deckOf, diffCards, dynamoNumber } from './deck.ts';
import { fixtureModel, fixtureModelText, fixtureTwin } from './fixture.testutil.ts';
import { runScenario } from './run-scenario.ts';

const model = fixtureModel();
const cards = deckOf(model);
const lines = fixtureModelText().split('\n');
const twin = fixtureTwin();
const calibrated = calibratedControls(twin);

describe('deckOf on delivery.dyn (criteria 4.1, 4.2)', () => {
  it('has one card per equation line, in file order, with the line numbers of the file', () => {
    const equationLines = lines.map((text, index) => ({ text, line: index + 1 })).filter(({ text }) => /^[LRACNT] /.test(text));
    expect(cards.map((card) => card.line)).toEqual(equationLines.map(({ line }) => line));
    expect(cards).toHaveLength(52);
  });

  it('shows no text that the file does not hold', () => {
    for (const card of cards) {
      const source = lines[card.line - 1] ?? '';
      expect(source.startsWith(card.kind), card.id).toBe(true);
      expect(source.slice(6).startsWith(card.equation), card.id).toBe(true);
      const tail = source.slice(6 + card.equation.length);
      expect(tail.includes(card.note), card.id).toBe(true);
      if (card.units !== '') expect(source.endsWith(card.units), card.id).toBe(true);
      expect(source.split(/\s+/).join(' ')).toBe(
        [card.kind, card.equation, card.note, card.units].filter((part) => part !== '').join(' '),
      );
    }
  });

  it('puts the equation in column 7 and the type letter in column 1', () => {
    const [first] = cardRows(cards[0] ?? { kind: 'A' as const, equation: '' });
    expect(first?.[0]).toBe(cards[0]?.kind);
    expect(first?.slice(1, 6)).toBe('     ');
    expect(first?.slice(6, 6 + 5)).toBe(cards[0]?.equation.slice(0, 5));
  });

  it('continues ARRTAB over a second card of at most 72 columns and cuts nothing', () => {
    const table = cards.find((card) => card.name === 'ARRTAB');
    expect(table).toBeDefined();
    const rows = cardRows(table ?? cards[0]!);
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) expect(row.length).toBeLessThanOrEqual(CARD_COLUMNS);
    expect(rows[1]?.[0]).toBe('X');
    expect(rows.map((row) => row.slice(6)).join('')).toBe(table?.equation);
  });

  it('gives a short equation a single row', () => {
    const agshr = cards.find((card) => card.name === 'AGSHR');
    expect(cardRows(agshr ?? cards[0]!)).toEqual([`C     ${agshr?.equation}`]);
  });

  it('marks the Lever cards and only those', () => {
    expect(cards.filter((card) => card.lever !== null).map((card) => card.lever)).toEqual(
      PARAMETERS.map((parameter) => parameter.name).filter((name) => cards.some((card) => card.lever === name)),
    );
    expect(new Set(cards.filter((card) => card.lever !== null).map((card) => card.lever))).toEqual(
      new Set(PARAMETERS.map((parameter) => parameter.name)),
    );
  });

  it('shows 23 cards by default and every entry of the deck list names a card', () => {
    expect(cards.filter((card) => card.inDeck)).toHaveLength(IN_DECK.length);
    expect(IN_DECK).toHaveLength(23);
    for (const entry of IN_DECK) expect(cards.some((card) => card.id === entry || card.name === entry), entry).toBe(true);
  });

  it('keeps the N card of a Level apart from its L card', () => {
    const reviews = cards.filter((card) => card.name === 'REVIEW');
    expect(reviews.map((card) => card.kind)).toEqual(['L', 'N']);
    expect(reviews.every((card) => card.inDeck)).toBe(true);
    expect(cards.filter((card) => card.name === 'BACKLOG').map((card) => [card.kind, card.inDeck])).toEqual([['L', true], ['N', false]]);
  });
});

describe('card map (criteria 4.7, 5.1)', () => {
  const variableNames = new Set([...model.variables, ...model.constants, ...model.tables].map((entry) => entry.name));

  it('has every Element id as a variable of the checked model', () => {
    for (const id of ELEMENT_IDS) expect(variableNames.has(id), id).toBe(true);
  });

  it('has every card name of the map in the file, and every Element it names', () => {
    for (const [name, elements] of Object.entries(ELEMENT_OF_CARD)) {
      expect(cards.some((card) => card.name === name), name).toBe(true);
      for (const element of elements) expect(ELEMENT_IDS).toContain(element);
    }
  });

  it('gives every Element at least one card, and cardsOfElement is the inverse', () => {
    for (const element of ELEMENT_IDS) {
      const names = cardsOfElement(element);
      expect(names.length, element).toBeGreaterThan(0);
      for (const name of names) expect(ELEMENT_OF_CARD[name]).toContain(element);
    }
  });

  it('names the card of a cited variable, or the calibration file', () => {
    expect(cardOfVariable(model, 'REVQ')).toBe('REVQ');
    expect(cardOfVariable(model, 'AGSHR')).toBe('AGSHR');
    expect(cardOfVariable(model, 'holdout merges error')).toBe(CALIBRATION_CARD);
  });
});

describe('diffCards (criterion 4.7)', () => {
  it('lists the Levers that differ from the calibrated value, in file order, with who changed them', () => {
    const controls = { ...calibrated, AGSHR: 0.4, TESTGATE: 1, PRCAP: 0.5, REVIEWERS: (calibrated.REVIEWERS ?? 10) + 3 };
    const changes = diffCards(cards, controls, calibrated, { AGSHR: 'ask', TESTGATE: 'ask' });
    expect(changes.map((change) => change.name)).toEqual(
      cards.filter((card) => card.lever !== null && controls[card.lever] !== calibrated[card.lever]).map((card) => card.lever),
    );
    expect(changes).toHaveLength(4);
    const agshr = changes.find((change) => change.name === 'AGSHR');
    expect(agshr).toMatchObject({ was: calibrated.AGSHR, now: 0.4, by: 'ask' });
    expect(changes.find((change) => change.name === 'PRCAP')?.by).toBe('user');
    expect(agshr?.line).toBe(cards.find((card) => card.name === 'AGSHR')?.line);
  });

  it('is empty when nothing differs', () => {
    expect(diffCards(cards, calibrated, calibrated)).toEqual([]);
  });

  // Feature: resurrection-ui, Property 2: Every Lever at its calibrated value gives the Baseline and no changed card
  it('Property 2: any sequence of changes that ends at the calibrated values gives an empty diff and the Baseline Run_ID', () => {
    const lever = fc.constantFrom(...PARAMETERS.map((parameter) => parameter.name));
    const change = fc.tuple(lever, fc.double({ min: 0, max: 1, noNaN: true }));
    fc.assert(
      fc.property(fc.array(change, { maxLength: 8 }), (changes) => {
        let controls = { ...calibrated };
        for (const [name, fraction] of changes) {
          const spec = PARAMETERS.find((parameter) => parameter.name === name)!;
          const { min, max } = leverRange(spec, calibrated);
          const raw = min + fraction * (max - min);
          controls = { ...controls, [name]: spec.integer ? Math.round(raw) : raw };
        }
        for (const spec of PARAMETERS) controls = { ...controls, [spec.name]: calibrated[spec.name] ?? spec.min };
        expect(diffCards(cards, controls, calibrated)).toEqual([]);
        const overrides = changedOverrides(controls, calibrated);
        expect(overrides).toEqual({});
        const runs = runScenario(twin, model, overrides);
        expect(runs.scenario.runId).toBe(runs.baseline.runId);
      }),
      { numRuns: 100 },
    );
  });
});

describe('dynamoNumber', () => {
  it('prints a value as DYNAMO text', () => {
    expect(dynamoNumber(0.4)).toBe('0.4');
    expect(dynamoNumber(14)).toBe('14');
    expect(dynamoNumber(0.1 + 0.2)).toBe('0.3');
  });
});