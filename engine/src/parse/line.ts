import type { Diagnostic } from '../diagnostics.ts';
import { isBlank, trimBlanks } from '../text.ts';

/** Keywords of Statements that have a Body (requirement 2.4). */
const BODY_KEYWORDS = ['L', 'R', 'A', 'C', 'N', 'T', 'SPEC', 'PRINT', 'PLOT'] as const;
export type BodyKeyword = (typeof BODY_KEYWORDS)[number];

const BODY_PUNCTUATION = '+-*/().,=';

/** What one line of the Normalized_Model_Text is. A blank-only line is no Statement. */
export type LineClass =
  | { readonly kind: 'empty' }
  | { readonly kind: 'title'; readonly text: string }
  | { readonly kind: 'note'; readonly text: string }
  | {
      readonly kind: 'statement';
      readonly keyword: BodyKeyword;
      readonly body: string; // by the rule of the final space; every character is in the Body alphabet
      readonly bodyColumn: number; // column of the Body's first character
      readonly rest: string; // the raw text after the Body, up to the end of the line
      readonly restColumn: number; // column of the first character of `rest`
      readonly comment: string; // `rest` with leading and trailing blanks removed
    }
  | { readonly kind: 'error'; readonly diagnostic: Diagnostic };

function isBodyKeyword(word: string): word is BodyKeyword {
  return (BODY_KEYWORDS as readonly string[]).includes(word);
}

/** The Body alphabet of requirement 2.5: `A`-`Z`, `0`-`9`, `+ - * / ( ) . , =`. */
export function isBodyCharacter(character: string): boolean {
  return (
    (character >= 'A' && character <= 'Z') ||
    (character >= '0' && character <= '9') ||
    (character.length === 1 && BODY_PUNCTUATION.includes(character))
  );
}

/** The whole code point that starts at `index`, so that a quoted character is never half a pair. */
function characterAt(text: string, index: number): string {
  const codePoint = text.codePointAt(index);
  return codePoint === undefined ? '' : String.fromCodePoint(codePoint);
}

function error(lineNumber: number, column: number, code: Diagnostic['code'], message: string): LineClass {
  return { kind: 'error', diagnostic: { line: lineNumber, column, code, message } };
}

/**
 * Classifies one line of the Normalized_Model_Text. The first matching rule applies:
 * empty or blanks only; a leading blank; a title; an unknown Leading_Word; a note;
 * a missing Body; a character outside the Body alphabet; otherwise a Statement with
 * a Body. Positions are columns counted from 1 in UTF-16 code units (requirement 2.1).
 */
export function classifyLine(line: string, lineNumber: number): LineClass {
  let first = 0;
  while (first < line.length && isBlank(line.charAt(first))) first += 1;
  if (first === line.length) return { kind: 'empty' };

  if (first > 0) {
    return error(
      lineNumber,
      first + 1,
      'P_LEADING_BLANK',
      'Expected the Keyword in column 1, but the Statement starts with a blank.',
    );
  }

  if (line.charAt(0) === '*') return { kind: 'title', text: trimBlanks(line.slice(1)) };

  let wordEnd = 0;
  while (wordEnd < line.length && !isBlank(line.charAt(wordEnd))) wordEnd += 1;
  const word = line.slice(0, wordEnd);

  if (word === 'NOTE') return { kind: 'note', text: trimBlanks(line.slice(wordEnd)) };

  if (!isBodyKeyword(word)) {
    return error(
      lineNumber,
      1,
      'P_UNKNOWN_KEYWORD',
      `Expected a Keyword (L, R, A, C, N, T, SPEC, PRINT, PLOT, NOTE or *) in column 1, but '${word}' is not a Keyword.`,
    );
  }

  let bodyStart = wordEnd;
  while (bodyStart < line.length && isBlank(line.charAt(bodyStart))) bodyStart += 1;
  if (bodyStart === line.length) {
    return error(lineNumber, 1, 'P_MISSING_BODY', `Expected a Body after the Keyword '${word}'.`);
  }

  let bodyEnd = bodyStart;
  while (bodyEnd < line.length && !isBlank(line.charAt(bodyEnd))) bodyEnd += 1;
  const body = line.slice(bodyStart, bodyEnd);

  for (let index = 0; index < body.length; index += 1) {
    if (!isBodyCharacter(body.charAt(index))) {
      return error(
        lineNumber,
        bodyStart + index + 1,
        'P_BAD_CHARACTER',
        `Expected a Body character from A-Z, 0-9, + - * / ( ) . , or =, but found '${characterAt(body, index)}'.`,
      );
    }
  }

  const rest = line.slice(bodyEnd);
  return {
    kind: 'statement',
    keyword: word,
    body,
    bodyColumn: bodyStart + 1,
    rest,
    restColumn: bodyEnd + 1,
    comment: trimBlanks(rest),
  };
}
