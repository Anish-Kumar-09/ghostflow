/**
 * Scanning of Names and numeric literals (requirement 2.6).
 *
 * The scanners work on a string and an index and never recurse. They report where a
 * literal stops being valid, so that the Body scanners can place a P_BODY_FORM
 * Diagnostic at the first character that cannot continue the form (requirement 2.12).
 */

export function isDigit(character: string): boolean {
  return character >= '0' && character <= '9';
}

export function isUpperLetter(character: string): boolean {
  return character >= 'A' && character <= 'Z';
}

/**
 * The end index of the Name that starts at `start`: an uppercase letter followed by
 * uppercase letters or digits. Returns `start` when no Name starts there.
 */
export function scanName(text: string, start: number): number {
  if (!isUpperLetter(text.charAt(start))) return start;
  let end = start + 1;
  while (isUpperLetter(text.charAt(end)) || isDigit(text.charAt(end))) end += 1;
  return end;
}

export type NumberScan =
  | { readonly ok: true; readonly end: number; readonly value: number }
  /**
   * `at` is the index of the first character that cannot continue a literal, or the
   * length of the text when the text ends inside a literal (`.`, `1E`, `1E+`).
   */
  | { readonly ok: false; readonly at: number };

/**
 * Scans an unsigned numeric literal that starts at `start`: one or more digits with at
 * most one decimal point before, between or after them (`.25`, `0.5`, `42600.`),
 * optionally followed by `E`, an optional sign and one or more digits (`12E6`,
 * `1.5E-3`, `1.E+2`). The value is the ECMAScript String-to-Number conversion of the
 * literal's text, so `.1` is the double nearest 0.1 and `1E400` is Infinity.
 */
export function scanNumber(text: string, start: number): NumberScan {
  let index = start;
  let digitsBefore = 0;
  while (isDigit(text.charAt(index))) {
    index += 1;
    digitsBefore += 1;
  }

  if (text.charAt(index) === '.') {
    index += 1;
    let digitsAfter = 0;
    while (isDigit(text.charAt(index))) {
      index += 1;
      digitsAfter += 1;
    }
    if (digitsBefore === 0 && digitsAfter === 0) return { ok: false, at: index };
  } else if (digitsBefore === 0) {
    return { ok: false, at: start };
  }

  if (text.charAt(index) === 'E') {
    let exponentIndex = index + 1;
    const sign = text.charAt(exponentIndex);
    if (sign === '+' || sign === '-') exponentIndex += 1;
    if (!isDigit(text.charAt(exponentIndex))) return { ok: false, at: exponentIndex };
    while (isDigit(text.charAt(exponentIndex))) exponentIndex += 1;
    index = exponentIndex;
  }

  return { ok: true, end: index, value: Number(text.slice(start, index)) };
}
