/**
 * Text helpers shared by the Parser, the Pretty_Printer and the Checker.
 *
 * Columns and positions in this engine are string indexes plus 1, so they count
 * UTF-16 code units and a tab is one column (requirement 2.1).
 */

const BYTE_ORDER_MARK = '\uFEFF';

/**
 * Normalized_Model_Text: one leading byte-order mark dropped, then each `\r\n`
 * replaced by `\n` in a single left-to-right pass. `\r\r\n` therefore keeps its
 * first `\r`, and a lone `\r` is never touched.
 */
export function normalizeText(modelText: string): string {
  const withoutMark = modelText.startsWith(BYTE_ORDER_MARK) ? modelText.slice(1) : modelText;
  return withoutMark.replaceAll('\r\n', '\n');
}

/**
 * The lines of a Normalized_Model_Text: the text between line endings. A text that
 * ends with a line ending has an empty last line, which creates no Statement.
 */
export function splitLines(normalizedText: string): readonly string[] {
  return normalizedText.split('\n');
}

/** A blank is a space or a tab, and nothing else. */
export function isBlank(character: string): boolean {
  return character === ' ' || character === '\t';
}

/**
 * Removes leading and trailing blanks only. `String.prototype.trim` would also strip
 * `\r`, form feeds and no-break spaces, which a Comment, note or title keeps.
 */
export function trimBlanks(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isBlank(text.charAt(start))) start += 1;
  while (end > start && isBlank(text.charAt(end - 1))) end -= 1;
  return text.slice(start, end);
}

/**
 * Compares two strings by UTF-16 code units, one code unit at a time from the
 * first, so a string sorts before every longer string that starts with it. The
 * result does not depend on the locale (requirement 1.4).
 */
export function compareCodeUnits(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
