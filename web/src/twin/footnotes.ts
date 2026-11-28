import type { CheckedModel } from '@reality-twin/engine';
import type { ExplanationPart } from '@reality-twin/api/shared/explanation';
import { cardOfVariable } from './card-map.ts';

/** A piece of text, or the number of the footnote that replaces a citation. */
export type NumberedPart = { readonly text: string } | { readonly n: number };

/** One footnote: where the cited number comes from. */
export interface Footnote {
  readonly n: number;
  readonly factId: string;
  /** The DYNAMO card the variable belongs to, or "calibration file". */
  readonly card: string;
  readonly runId: string;
  readonly variable: string;
  readonly week: number | null;
}

/**
 * Replaces each citation by a footnote number: 1 for the first distinct Fact, 2 for the next and so on, in order of first
 * use. A Fact cited twice keeps its number. Text with no citation gives no notes.
 */
export function numberCitations(
  parts: readonly ExplanationPart[],
  model: CheckedModel,
): { readonly parts: NumberedPart[]; readonly notes: Footnote[] } {
  const numbers = new Map<string, number>();
  const notes: Footnote[] = [];
  const numbered: NumberedPart[] = [];
  for (const part of parts) {
    if (!('factId' in part)) {
      numbered.push({ text: part.text });
      continue;
    }
    let n = numbers.get(part.factId);
    if (n === undefined) {
      n = notes.length + 1;
      numbers.set(part.factId, n);
      notes.push({
        n,
        factId: part.factId,
        card: cardOfVariable(model, part.variable),
        runId: part.runId,
        variable: part.variable,
        week: part.week,
      });
    }
    numbered.push({ n });
  }
  return { parts: numbered, notes };
}