import {
  BUILT_IN_NAMES,
  type Comment,
  type ParseResult,
  type Pos,
  type Statement,
} from '../ast.ts';
import { sortDiagnostics, type Diagnostic } from '../diagnostics.ts';
import { normalizeText, splitLines } from '../text.ts';
import { BODY_FORMS, parseBody } from './body.ts';
import { classifyLine, type LineClass } from './line.ts';
import { parseUnits } from './units-decl.ts';

type StatementLine = Extract<LineClass, { kind: 'statement' }>;

/** The whole code point that starts at `index`, so that a quoted character is never half a pair. */
function characterAt(text: string, index: number): string {
  const codePoint = text.codePointAt(index);
  return codePoint === undefined ? '' : String.fromCodePoint(codePoint);
}

/** Rank of a code among Diagnostics at one column: a Body without its form comes first (requirement 3.2). */
function rank(code: Diagnostic['code']): number {
  if (code === 'P_BODY_FORM') return 0;
  if (code === 'P_UNKNOWN_FUNCTION') return 1;
  return 2;
}

/**
 * The one Diagnostic that a Malformed_Statement gets: the candidate with the lowest
 * column, and at equal columns a Body without its form before an unknown function.
 */
export function pickDiagnostic(candidates: readonly Diagnostic[]): Diagnostic {
  const [first, ...others] = candidates;
  if (first === undefined) throw new RangeError('pickDiagnostic needs at least one candidate');
  let best = first;
  for (const candidate of others) {
    if (candidate.column < best.column || (candidate.column === best.column && rank(candidate.code) < rank(best.code))) {
      best = candidate;
    }
  }
  return best;
}

/** Reads the Body and the Comment of one Statement: the Statement, or the Diagnostic it gets. */
function parseStatementLine(classified: StatementLine, line: number): Statement | Diagnostic {
  const { keyword, body, bodyColumn } = classified;
  const parsedBody = parseBody(keyword, body, line, bodyColumn);
  const parsedUnits = parseUnits(classified.rest, line, classified.restColumn);

  const candidates: Diagnostic[] = [];
  if (parsedBody.formError !== null) {
    const form = BODY_FORMS[keyword];
    const at = parsedBody.formError;
    candidates.push({
      line,
      column: bodyColumn + at,
      code: 'P_BODY_FORM',
      message:
        at >= body.length
          ? `Expected ${form}, but the Body ends before the form is complete.`
          : `Expected ${form}, but found '${characterAt(body, at)}'.`,
    });
  }
  if (parsedBody.unknownFunction !== null) {
    const { index, name } = parsedBody.unknownFunction;
    candidates.push({
      line,
      column: bodyColumn + index,
      code: 'P_UNKNOWN_FUNCTION',
      message: `Expected a Built_In function name (${BUILT_IN_NAMES.join(', ')}) before '(', but '${name}' is not a Built_In.`,
    });
  }
  if (parsedUnits.defect !== null) {
    const { code, column, message } = parsedUnits.defect;
    candidates.push({ line, column, code, message });
  }
  if (candidates.length > 0) return pickDiagnostic(candidates);

  const content = parsedBody.content;
  if (content === null) throw new RangeError('a Body without a form error has content');
  const bodyPos: Pos = { line, column: bodyColumn };
  const comment: Comment = { text: classified.comment, units: parsedUnits.units };

  switch (content.kind) {
    case 'L':
    case 'R':
    case 'A':
    case 'N':
      return { kind: content.kind, line, bodyPos, name: content.name, comment, rhs: content.rhs };
    case 'C':
      return { kind: 'C', line, bodyPos, name: content.name, comment, value: content.value };
    case 'T':
      return { kind: 'T', line, bodyPos, name: content.name, comment, values: content.values };
    case 'SPEC':
      return {
        kind: 'SPEC',
        line,
        bodyPos,
        dt: content.dt,
        length: content.length,
        prtper: content.prtper,
        pltper: content.pltper,
        comment,
      };
    case 'PRINT':
      return { kind: 'PRINT', line, bodyPos, names: content.names, comment };
    case 'PLOT':
      return { kind: 'PLOT', line, bodyPos, groups: content.groups, comment };
  }
}

function isDiagnostic(value: Statement | Diagnostic): value is Diagnostic {
  return 'code' in value;
}

/**
 * Parses a Model_Text. It returns either the AST with the Normalized_Model_Text, or no
 * AST and exactly one Diagnostic for each Malformed_Statement, in line order
 * (requirements 3.1 and 3.2). It never throws, whatever the text.
 */
export function parse(modelText: string): ParseResult {
  const normalizedText = normalizeText(modelText);
  const lines = splitLines(normalizedText);
  const statements: Statement[] = [];
  const diagnostics: Diagnostic[] = [];
  let sawTitle = false;

  for (const [index, text] of lines.entries()) {
    const line = index + 1;
    const classified = classifyLine(text, line);
    switch (classified.kind) {
      case 'empty':
        break;
      case 'error':
        diagnostics.push(classified.diagnostic);
        break;
      case 'title':
        if (sawTitle) {
          diagnostics.push({
            line,
            column: 1,
            code: 'P_SECOND_TITLE',
            message: 'Expected at most one title Statement, but the Model_Text has more than one.',
          });
        } else {
          sawTitle = true;
          statements.push({ kind: '*', line, text: classified.text });
        }
        break;
      case 'note':
        statements.push({ kind: 'NOTE', line, text: classified.text });
        break;
      case 'statement': {
        const result = parseStatementLine(classified, line);
        if (isDiagnostic(result)) diagnostics.push(result);
        else statements.push(result);
        break;
      }
    }
  }

  if (diagnostics.length > 0) return { ok: false, diagnostics: sortDiagnostics(diagnostics) };
  return { ok: true, ast: { statements }, normalizedText };
}
