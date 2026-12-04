/**
 * The explanation of a scenario: the Fact a sentence may cite, the template that needs no LLM, the validator that every
 * explanation passes before it is shown, and the expansion of markers into citations.
 *
 * Pure: no Node API, no I/O, no clock, no randomness. The browser and the functions both import this file.
 */

/**
 * Which run or file a Fact comes from. `delta` is the change from the baseline to the scenario, as `compare` computed it.
 * `gate-off` and `gate-on` are the same change with the test gate held off and on.
 */
export type FactRole = 'baseline' | 'scenario' | 'delta' | 'gate-off' | 'gate-on' | 'calibration';

/** One engine value with the exact text a sentence may show for it. */
export interface Fact {
  /** `F1`, `F2`, ... The marker `{F3}` in a text refers to the Fact with this id. */
  readonly id: string;
  readonly role: FactRole;
  /** The Run_ID the value comes from. For a change it is `<baseline Run_ID>..<scenario Run_ID>`. */
  readonly runId: string;
  /** LEADTM, REVQ, MERGWK, GHOST or RWSHR. */
  readonly variable: string;
  /** The week of the value; null for a calibration fact. */
  readonly week: number | null;
  /** As the engine holds it. For a change, the scenario minus the baseline. */
  readonly value: number;
  /** The exact text a sentence may show: "4.2", "12%". For a change it is the size of the change, with no sign. */
  readonly display: string;
  /** "weeks", "PRs", "PRs/week" or "%". Empty when the display carries its own unit. */
  readonly unit: string;
}

export type ValidationResult = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/** Number words that a model may not use, because the validator can only check digits (design: "Number words"). */
const NUMBER_WORDS = [
  'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy',
  'eighty', 'ninety', 'hundred', 'thousand', 'million', 'dozen', 'double', 'triple', 'twice', 'thrice', 'half',
];
const NUMBER_WORD_PATTERN = new RegExp(`\\b(?:${NUMBER_WORDS.join('|')})\\b`, 'i');

/** A marker, or a number token. The two alternatives never overlap, because a marker is consumed whole. */
const MARKER_OR_NUMBER = /\{F(\d+)\}|-?\d+(?:[.,]\d+)*%?/g;
/** After a number: spaces, an optional unit word, spaces, then a marker. */
const MARKER_AFTER = /^\s*(?:[A-Za-z]+(?:\/[A-Za-z]+)*)?\s*\{F(\d+)\}/;
const WEEK_WORD_BEFORE = /\bweeks?\s+$/i;
const WEEK_WORD_AFTER = /^\s*weeks?\b/i;

export const MIN_SENTENCES = 2;
export const MAX_SENTENCES = 3;

function splitSentences(text: string): string[] {
  // A full stop between two digits is a decimal point and is not followed by a space, so it never splits.
  return text
    .split(/[.!?]+(?=\s|$)/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Checks an explanation text against its facts. The four rules (design, "Facts and the explanation"):
 * 1. 2 or 3 sentences; 2. every marker names a fact; 3. every number is directly followed by a marker whose fact has the
 * same display text (the exception is a whole number next to the word week or weeks that equals a fact's week or the
 * horizon); 4. no number word from the deny list.
 */
export function validateExplanation(text: string, facts: readonly Fact[], horizon: number): ValidationResult {
  const sentences = splitSentences(text);
  if (sentences.length < MIN_SENTENCES || sentences.length > MAX_SENTENCES) {
    return { ok: false, reason: `rule 1: the text has ${sentences.length} sentences, and ${MIN_SENTENCES} to ${MAX_SENTENCES} are allowed` };
  }
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const word = NUMBER_WORD_PATTERN.exec(text);
  if (word !== null) return { ok: false, reason: `rule 4: the number word "${word[0]}" is not allowed` };
  const weeks = new Set<number>([horizon]);
  for (const fact of facts) if (fact.week !== null) weeks.add(fact.week);

  for (const match of text.matchAll(MARKER_OR_NUMBER)) {
    const token = match[0];
    if (match[1] !== undefined) {
      if (!byId.has(`F${match[1]}`)) return { ok: false, reason: `rule 2: the marker ${token} names no fact` };
      continue;
    }
    const start = match.index ?? 0;
    const after = text.slice(start + token.length);
    const marker = MARKER_AFTER.exec(after);
    if (marker !== null) {
      const fact = byId.get(`F${marker[1]}`);
      if (fact === undefined) return { ok: false, reason: `rule 2: the marker {F${marker[1]}} names no fact` };
      if (fact.display !== token) {
        return { ok: false, reason: `rule 3: the number ${token} is cited to {${fact.id}}, whose display text is ${fact.display}` };
      }
      continue;
    }
    const structural =
      /^\d+$/.test(token) &&
      weeks.has(Number(token)) &&
      (WEEK_WORD_BEFORE.test(text.slice(0, start)) || WEEK_WORD_AFTER.test(after));
    if (!structural) return { ok: false, reason: `rule 3: the number ${token} has no marker` };
  }
  return { ok: true };
}

/** A piece of an explanation for display. A citation part carries the fact it refers to. */
export type ExplanationPart =
  | { readonly text: string }
  | { readonly text: string; readonly factId: string; readonly runId: string; readonly variable: string; readonly week: number | null };

/** Splits a text at its markers. A marker becomes a citation part; a marker that names no fact stays as plain text. */
export function expandCitations(text: string, facts: readonly Fact[]): ExplanationPart[] {
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const parts: ExplanationPart[] = [];
  let last = 0;
  for (const match of text.matchAll(/\{F(\d+)\}/g)) {
    const start = match.index ?? 0;
    const fact = byId.get(`F${match[1]}`);
    if (fact === undefined) continue;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: fact.id, factId: fact.id, runId: fact.runId, variable: fact.variable, week: fact.week });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

// ---- The template -----------------------------------------------------------------------------------------------

function unitText(fact: Fact): string {
  return fact.unit === '' || fact.unit === '%' ? '' : ` ${fact.unit}`;
}

/** A number as a sentence may show it: the display text, its unit word, and its marker. */
function figure(fact: Fact): string {
  return `${fact.display}${unitText(fact)} {${fact.id}}`;
}

function find(facts: readonly Fact[], variable: string, role: FactRole): Fact | undefined {
  return facts.find((fact) => fact.variable === variable && fact.role === role);
}

/** "rises by 0.4 weeks {F3}", in the direction of the change; a change that shows as zero has no direction. */
function verb(fact: Fact): string {
  if (Number.parseFloat(fact.display) === 0) return `changes by ${figure(fact)}`;
  return `${fact.value < 0 ? 'falls' : 'rises'} by ${figure(fact)}`;
}

/** "a rise of 7.8 PRs {F11}". */
function noun(fact: Fact): string {
  if (Number.parseFloat(fact.display) === 0) return `a change of ${figure(fact)}`;
  return `${fact.value < 0 ? 'a fall' : 'a rise'} of ${figure(fact)}`;
}

function timeSentence(facts: readonly Fact[]): string {
  const lead = find(facts, 'LEADTM', 'delta');
  const queue = find(facts, 'REVQ', 'delta');
  const parts = [
    lead === undefined ? null : `lead time ${verb(lead)}`,
    queue === undefined ? null : `the review queue ${verb(queue)}`,
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) return 'The twin holds no lead time or review queue figure for this comparison.';
  const week = (lead ?? queue)?.week ?? null;
  const when = week === null ? '' : ` by week ${week}`;
  return `Compared with the baseline, the twin suggests that${when} ${parts.join(' and ')}.`;
}

function ghostSentence(facts: readonly Fact[]): string {
  const off = find(facts, 'GHOST', 'gate-off');
  const on = find(facts, 'GHOST', 'gate-on');
  if (off !== undefined && on !== undefined) return `For ghost work, adding a test gate turns ${noun(off)} into ${noun(on)}.`;
  const ghost = find(facts, 'GHOST', 'delta');
  if (ghost === undefined) return 'The twin holds no ghost work figure for this comparison.';
  return `Ghost work, the code that has to be written again, ${verb(ghost)}.`;
}

function mergeSentence(facts: readonly Fact[]): string {
  const merges = find(facts, 'MERGWK', 'delta');
  if (merges === undefined) return 'The twin holds no merge figure for this comparison.';
  return `The merge rate ${verb(merges)}.`;
}

/**
 * The explanation without an LLM: three short sentences (what the change does to lead time and the review queue, to ghost
 * work, and to merges), which cite at most five facts. Every number is followed by its marker, and a missing fact is left
 * out with a plain sentence, so the result passes `validateExplanation` for any facts (Property 1). The static text holds
 * no digit and no number word. The backtest verdict is not here: it is in the Trust tab and the slim note (criterion 7.3).
 */
export function renderTemplate(facts: readonly Fact[]): string {
  return [timeSentence(facts), ghostSentence(facts), mergeSentence(facts)].join(' ');
}

/** The first `count` sentences of a text, with their own punctuation and single spaces between them. */
export function leadingSentences(text: string, count: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const kept: string[] = [];
  let from = 0;
  for (const match of flat.matchAll(/[.!?]+(?=\s|$)/g)) {
    if (kept.length >= count) break;
    const end = (match.index ?? 0) + match[0].length;
    const sentence = flat.slice(from, end).trim();
    if (sentence.replace(/[.!?]+/g, '').trim() !== '') kept.push(sentence);
    from = end;
  }
  return kept.join(' ');
}
