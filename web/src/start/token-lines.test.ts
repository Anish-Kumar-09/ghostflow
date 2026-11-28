import { describe, expect, it } from 'vitest';
import { fixtureModel } from '../app.testutil.ts';
import { ELEMENT_IDS } from '../twin/card-map.ts';
import { deckOf } from '../twin/deck.ts';
import { ELEMENTS } from '../workspace/flow-layout.ts';
import { HERO_CARD_IDS, heroCards, printedLine, punchesOf, STACKED, tokenLines, tokenPath, WIDE } from './token-lines.ts';

const model = fixtureModel();
const cards = heroCards(deckOf(model));
const fileLines = model.normalizedText.split('\n');

describe('the Hero cards (criterion 1.2)', () => {
  it('are the four cards of the stack, and each prints the start of its own line of the file', () => {
    expect(cards.map((card) => card.id)).toEqual([...HERO_CARD_IDS]);
    for (const card of cards) {
      const shown = printedLine(card);
      expect(fileLines[card.line - 1]?.startsWith(shown)).toBe(true);
      expect(shown.slice(6)).toBe(card.equation);
    }
  });

  it('punches characters in the IBM 026 code and nothing for a blank', () => {
    expect(punchesOf('A')).toEqual([0, 3]);
    expect(punchesOf('J')).toEqual([1, 3]);
    expect(punchesOf('S')).toEqual([2, 4]);
    expect(punchesOf('7')).toEqual([9]);
    expect(punchesOf('.')).toEqual([0, 5, 10]);
    expect(punchesOf(' ')).toEqual([]);
  });
});

describe('tokenLines (criterion 1.4)', () => {
  for (const [name, layout] of [['wide', WIDE], ['stacked', STACKED]] as const) {
    it(`joins every Element name on a card to that Element (${name})`, () => {
      const lines = tokenLines(cards, layout);
      const variables = new Set(model.variables.map((entry) => entry.name));
      for (const line of lines) {
        const card = cards.find((entry) => entry.id === line.from.card)!;
        const text = printedLine(card);
        expect(text.slice(line.from.column - 1, line.from.column - 1 + line.from.token.length)).toBe(line.from.token);
        expect(line.to.element).toBe(line.from.token);
        expect(ELEMENTS.some((spec) => spec.id === line.to.element)).toBe(true);
        expect(variables.has(line.to.element)).toBe(true);
        expect(line.from.x).toBeGreaterThan(0);
        expect(line.from.x).toBeLessThan(layout.stage.width);
        expect(line.to.y).toBeLessThan(layout.stage.height);
        expect(tokenPath(line)).toMatch(/^M[\d.]+ [\d.]+C/);
      }
      // Every name of a shown card that is an Element, and no subscript, gives one line.
      const expected = cards.flatMap((card) =>
        [...printedLine(card).matchAll(/[A-Z][A-Z0-9]*/g)].filter(
          (match) => match.index >= 6 && printedLine(card)[match.index - 1] !== '.' && ELEMENT_IDS.some((id) => id === match[0]),
        ),
      );
      expect(lines).toHaveLength(expected.length);
      expect(lines.length).toBeGreaterThanOrEqual(8);
    });
  }
});
