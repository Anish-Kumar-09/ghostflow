/**
 * The text of a numeric literal for the Pretty_Printer (requirement 3.6).
 *
 * `String` returns the shortest text that converts back to the same double, so the
 * Parser reads the literal as the same IEEE-754 double. `e` becomes `E`, which is the
 * exponent letter of a DYNAMO literal (`1e+21` becomes `1E+21`, `5e-324` becomes
 * `5E-324`). Infinity, which the Parser reads from `1E400`, is written as `1E400`. In a
 * signed position a negative value and -0 get a leading `-`; an unsigned position (an
 * expression literal or a SPEC value) is never negative in a Well_Formed_AST.
 */
export function numberText(value: number, signed: boolean): string {
  const negative = signed && (value < 0 || Object.is(value, -0));
  const magnitude = Math.abs(value);
  const text = magnitude === Infinity ? '1E400' : String(magnitude).replace('e', 'E');
  return negative ? `-${text}` : text;
}
