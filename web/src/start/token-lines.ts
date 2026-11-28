import { ELEMENT_IDS, type ElementId } from '../twin/card-map.ts';
import type { DeckCard } from '../twin/deck.ts';
import { ELEMENTS, VIEW } from '../workspace/flow-layout.ts';

/** The cards of the Hero's stack, back to front, as `deckOf` names them: the two stocks and the flows between them. */
export const HERO_CARD_IDS = ['L BACKLOG', 'R START', 'R MERGE', 'L REVIEW'] as const;

/** Columns 2 to 6 of a card are blank: the equation starts at column 7. */
const EQUATION_COLUMN = 7;

/**
 * The fixed drawing of the Hero, in SVG user units of one `viewBox`, so that the card stack, the diagram's place and the
 * lines between them share one set of coordinates and the lines can be tested without a browser.
 */
export interface HeroLayout {
  readonly stage: { readonly width: number; readonly height: number };
  readonly card: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** Offset of each card from the one behind it. */
    readonly dx: number;
    readonly dy: number;
    readonly font: number;
    /** The advance of one character of the monospace face, as a share of `font`. */
    readonly advance: number;
    readonly padX: number;
    /** Baseline of the printed line, from the top of a card. */
    readonly lineY: number;
  };
  /** The box the diagram (and, at 1959, the Printout) is drawn in. The diagram fills its width. */
  readonly slot: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly diagram: { readonly x: number; readonly y: number; readonly width: number };
}

/** Two columns, from 960 px: cards on the left, the diagram on the right. */
export const WIDE: HeroLayout = {
  stage: { width: 1200, height: 392 },
  card: { x: 24, y: 20, width: 560, height: 236, dx: 10, dy: 34, font: 11, advance: 0.6, padX: 22, lineY: 22 },
  slot: { x: 626, y: 6, width: 560, height: 380 },
  diagram: { x: 626, y: 128, width: 560 },
};

/** One column, below 960 px: the cards over the diagram. */
export const STACKED: HeroLayout = {
  stage: { width: 400, height: 430 },
  card: { x: 6, y: 8, width: 392, height: 128, dx: 0, dy: 26, font: 8.4, advance: 0.6, padX: 8, lineY: 17 },
  slot: { x: 0, y: 222, width: 400, height: 204 },
  diagram: { x: 0, y: 270, width: 400 },
};

/** The text a card prints: the type letter in column 1 and the equation from column 7, as the file has it. */
export function printedLine(card: Pick<DeckCard, 'kind' | 'equation'>): string {
  return `${card.kind}${' '.repeat(EQUATION_COLUMN - 2)}${card.equation}`;
}

/** The Hero's cards, back to front, from the deck of the file. A name the deck does not hold is left out. */
export function heroCards(deck: readonly DeckCard[]): DeckCard[] {
  return HERO_CARD_IDS.flatMap((id) => deck.filter((card) => card.id === id));
}

/** The top-left corner of the card at `index` of the stack. */
export function cardOrigin(layout: HeroLayout, index: number): { readonly x: number; readonly y: number } {
  return { x: layout.card.x + index * layout.card.dx, y: layout.card.y + index * layout.card.dy };
}

export interface TokenLine {
  readonly from: { readonly card: string; readonly token: string; readonly column: number; readonly x: number; readonly y: number };
  readonly to: { readonly element: ElementId; readonly x: number; readonly y: number };
}

const NAME = /[A-Z][A-Z0-9]*/g;

function isElement(name: string): name is ElementId {
  return ELEMENT_IDS.some((id) => id === name);
}

/** The point an Element's line ends at: the middle of the top of its box, in the Hero's units. */
export function elementAnchor(layout: HeroLayout, element: ElementId): { readonly x: number; readonly y: number } {
  const spec = ELEMENTS.find((entry) => entry.id === element);
  if (spec === undefined) throw new Error(`No Element ${element} in the diagram.`);
  const scale = layout.diagram.width / VIEW.width;
  return { x: layout.diagram.x + (spec.box.x + spec.box.w / 2) * scale, y: layout.diagram.y + spec.box.y * scale };
}

/**
 * One line for each name in a shown card that is also an Element of the diagram, from the name where the card prints it to
 * that Element. The time subscripts (`.K`, `.JK`, `.KL`) are not names, so they draw nothing. Pure.
 */
export function tokenLines(cards: readonly DeckCard[], layout: HeroLayout): TokenLine[] {
  const { font, advance, padX, lineY } = layout.card;
  const width = font * advance;
  const lines: TokenLine[] = [];
  cards.forEach((card, index) => {
    const origin = cardOrigin(layout, index);
    const text = printedLine(card);
    for (const match of text.matchAll(NAME)) {
      const token = match[0];
      const at = match.index;
      // A name follows the start of the equation or an operator; a subscript follows a full stop.
      if (at < EQUATION_COLUMN - 1 || text[at - 1] === '.' || !isElement(token)) continue;
      lines.push({
        from: { card: card.id, token, column: at + 1, x: origin.x + padX + (at + token.length / 2) * width, y: origin.y + lineY - font * 0.85 },
        to: { element: token, ...elementAnchor(layout, token) },
      });
    }
  });
  return lines;
}

/** The SVG path of a line: it rises off the card, then falls onto its Element. */
export function tokenPath(line: TokenLine): string {
  const { x: x1, y: y1 } = line.from;
  const { x: x2, y: y2 } = line.to;
  const lift = Math.max(24, Math.abs(x2 - x1) * 0.12);
  const r = (value: number) => Math.round(value * 10) / 10;
  return `M${r(x1)} ${r(y1)}C${r(x1 + (x2 - x1) * 0.35)} ${r(y1 - lift)} ${r(x2)} ${r(Math.min(y1, y2) - lift)} ${r(x2)} ${r(y2)}`;
}

/** The rows of a punched card, top to bottom: 12, 11, 0, 1 ... 9. */
export const PUNCH_ROWS = 12;

/**
 * The holes of one character in the IBM 026 FORTRAN code, as row indexes (0 for row 12, 1 for row 11, 2 for row 0, n + 2
 * for row n). A blank, or a character the code does not hold, punches nothing.
 */
export function punchesOf(char: string): number[] {
  const row = (punch: number) => (punch === 12 ? 0 : punch === 11 ? 1 : punch + 2);
  const code = char.charCodeAt(0);
  if (char >= '0' && char <= '9') return [row(code - 48)];
  if (char >= 'A' && char <= 'I') return [row(12), row(code - 64)];
  if (char >= 'J' && char <= 'R') return [row(11), row(code - 73)];
  if (char >= 'S' && char <= 'Z') return [row(0), row(code - 81)];
  const special: Readonly<Record<string, readonly number[]>> = {
    '.': [12, 3, 8],
    ',': [0, 3, 8],
    '(': [0, 4, 8],
    ')': [12, 4, 8],
    '=': [3, 8],
    '+': [12],
    '-': [11],
    '*': [11, 4, 8],
    '/': [0, 1],
  };
  return (special[char] ?? []).map(row);
}
