import type { CheckedModel } from '@reality-twin/engine';

/**
 * The cards shown by default: those of the diagram and of the four Levers (23 of the file's cards). An entry is a name,
 * or `<type letter> <name>` when a name has more than one card.
 */
export const IN_DECK: readonly string[] = [
  'ARRIVE',
  'OPENH',
  'OPENA',
  'AGSHR',
  'BACKLOG',
  'START',
  'CAPAC',
  'REVIEWERS',
  'SIZEMX',
  'PRCAP',
  'REVIEW',
  'N REVIEW',
  'MRGFLO',
  'MERGE',
  'REVTIM',
  'TESTGATE',
  'MERGED',
  'DEFRAC',
  'GENG',
  'REWK',
  'GHOST',
  'LEADTM',
  'REVQ',
];

/** The boxes and valves of the stock and flow diagram. Each is a variable of the model, and its id is that variable's name. */
export const ELEMENT_IDS = ['ARRIVE', 'BACKLOG', 'START', 'REVIEW', 'MERGE', 'MERGED', 'ABANDR', 'REWK', 'GHOST'] as const;
export type ElementId = (typeof ELEMENT_IDS)[number];

/** Which Elements of the diagram a card lights up (and the reverse is `cardsOfElement`). A name is a card name of the file. */
export const ELEMENT_OF_CARD: Readonly<Record<string, readonly ElementId[]>> = {
  ARRIVE: ['ARRIVE'],
  OPENH: ['ARRIVE'],
  OPENA: ['ARRIVE'],
  AGSHR: ['ARRIVE'],
  BACKLOG: ['BACKLOG'],
  REVQ: ['BACKLOG'],
  START: ['START'],
  CAPAC: ['START'],
  REVIEWERS: ['START'],
  SIZEMX: ['START'],
  PRCAP: ['START'],
  REVIEW: ['REVIEW'],
  LEADTM: ['REVIEW'],
  REVTIM: ['REVIEW', 'MERGE'],
  MRGFLO: ['MERGE'],
  MERGE: ['MERGE'],
  TESTGATE: ['MERGE', 'GHOST'],
  MERGED: ['MERGED'],
  ABANDR: ['ABANDR'],
  DEFRAC: ['GHOST'],
  GENG: ['GHOST'],
  REWK: ['REWK'],
  GHOST: ['GHOST'],
};

/** The cards that light up with an Element. */
export function cardsOfElement(element: ElementId): string[] {
  return Object.keys(ELEMENT_OF_CARD)
    .filter((name) => ELEMENT_OF_CARD[name]?.includes(element))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The name used when a Fact comes from the Calibration_File, not from a card of the model. */
export const CALIBRATION_CARD = 'calibration file';

/** The card a cited variable belongs to: its own name when the model defines it as an equation, else the calibration file. */
export function cardOfVariable(model: CheckedModel, variable: string): string {
  const defined =
    model.variables.some((entry) => entry.name === variable) ||
    model.constants.some((entry) => entry.name === variable) ||
    model.tables.some((entry) => entry.name === variable);
  return defined ? variable : CALIBRATION_CARD;
}