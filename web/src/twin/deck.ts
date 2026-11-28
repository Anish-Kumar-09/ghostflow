import type { CheckedModel, Equation } from '@reality-twin/engine';
import { PARAMETERS } from '@reality-twin/api/shared/parameters';
import type { Controls } from './controls.ts';
import { IN_DECK } from './card-map.ts';

export type CardKind = 'L' | 'R' | 'A' | 'C' | 'N' | 'T';
export type LeverName = (typeof PARAMETERS)[number]['name'];

/** One card of delivery.dyn: an equation line of the file, split the way a 1959 card is split. */
export interface DeckCard {
  /** The name of the card in the editor: the type letter and the name, so `L BACKLOG` and `N BACKLOG` differ. */
  readonly id: string;
  /** 1-based line of the model text. */
  readonly line: number;
  readonly kind: CardKind;
  /** BACKLOG, START, AGSHR ... */
  readonly name: string;
  /** The text from column 7 up to where the description starts, exactly as the file has it. */
  readonly equation: string;
  /** The description, for the margin. */
  readonly note: string;
  /** The `(UNITS: ...)` declaration of the line, for the margin; empty when there is none. */
  readonly units: string;
  /** The Lever this card holds the constant of, or null. */
  readonly lever: LeverName | null;
  /** Shown by default: the cards of the diagram and of the four Levers. */
  readonly inDeck: boolean;
}

/** The columns of a card: 80 in all, and the equation field ends at column 72 (it starts at column 7). */
export const CARD_COLUMNS = 72;
const EQUATION_COLUMN = 7;

const KINDS: readonly string[] = ['L', 'R', 'A', 'C', 'N', 'T'];
const UNITS_TAIL = /\s*(\(UNITS:[^)]*\))\s*$/;

function isEquation(statement: { readonly kind: string }): statement is Equation {
  return KINDS.includes(statement.kind);
}

function leverOf(kind: string, name: string): LeverName | null {
  if (kind !== 'C') return null;
  return PARAMETERS.find((parameter) => parameter.name === name)?.name ?? null;
}

/**
 * The cards of the file, in file order, from the checked model's equations and the lines they came from. The deck holds no
 * text that the file does not hold: `equation`, `note` and `units` are slices of the equation's own line.
 */
export function deckOf(model: CheckedModel): DeckCard[] {
  const lines = model.normalizedText.split('\n');
  const cards: DeckCard[] = [];
  for (const statement of model.ast.statements) {
    if (!isEquation(statement)) continue;
    const source = lines[statement.line - 1] ?? '';
    const body = source.slice(1).trimStart();
    const split = body.search(/\s/);
    const equation = split === -1 ? body : body.slice(0, split);
    let rest = split === -1 ? '' : body.slice(split).trim();
    let units = '';
    const tail = UNITS_TAIL.exec(rest);
    if (tail !== null) {
      units = tail[1] ?? '';
      rest = rest.slice(0, tail.index).trim();
    }
    const id = `${statement.kind} ${statement.name}`;
    cards.push({
      id,
      line: statement.line,
      kind: statement.kind,
      name: statement.name,
      equation,
      note: rest,
      units,
      lever: leverOf(statement.kind, statement.name),
      inDeck: IN_DECK.some((entry) => entry === id || (statement.kind !== 'N' && entry === statement.name)),
    });
  }
  return cards;
}

/** The text of a card as it is printed on its first row: the type letter in column 1, the equation from column 7. */
export function cardRows(card: Pick<DeckCard, 'kind' | 'equation'>): string[] {
  const width = CARD_COLUMNS - EQUATION_COLUMN + 1;
  const rows: string[] = [];
  for (let at = 0; at < card.equation.length || rows.length === 0; at += width) {
    const lead = rows.length === 0 ? card.kind : 'X';
    rows.push(`${lead}${' '.repeat(EQUATION_COLUMN - 2)}${card.equation.slice(at, at + width)}`);
  }
  return rows;
}

/** A Lever card rewritten by a change: the old card (struck through in the editor) and the new one. */
export interface CardChange {
  readonly name: LeverName;
  readonly line: number;
  readonly was: number;
  readonly now: number;
  /** Who changed it: the person at the chip or the what-if bar. */
  readonly by: 'user' | 'ask';
}

/** The Lever cards whose value differs from the calibrated one, in file order. Empty when every Lever is calibrated. */
export function diffCards(
  cards: readonly DeckCard[],
  controls: Controls,
  calibrated: Controls,
  changedBy: Readonly<Partial<Record<string, 'user' | 'ask'>>> = {},
): CardChange[] {
  const changes: CardChange[] = [];
  for (const card of cards) {
    if (card.lever === null) continue;
    const now = controls[card.lever];
    const was = calibrated[card.lever];
    if (now === undefined || was === undefined || now === was) continue;
    changes.push({ name: card.lever, line: card.line, was, now, by: changedBy[card.lever] ?? 'user' });
  }
  return changes;
}

/** A constant as the card prints it: three significant digits, so a calibrated 0.0829358512606 reads 0.0829. Display only. */
export function displayNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(3)));
}

/** The number as DYNAMO text: no exponent, no trailing zeros. */
export function dynamoNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(12)));
}