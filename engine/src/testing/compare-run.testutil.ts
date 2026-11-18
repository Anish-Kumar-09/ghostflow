/**
 * The comparison of a fresh Run_Result with the recorded Reference_Run, and the messages of the
 * Regression_Test (requirements 12.8 and 12.9). Both sides are plain JSON values.
 */

/** The command that a human runs to create or regenerate the Reference_Run. */
export const FIXTURE_COMMAND = 'npm run fixture:reference -w engine';

type JsonRecord = Readonly<Record<string, unknown>>;

/** A field at which two values differ: its path, and the expected and actual values (undefined when a side has no such field). */
export interface Difference {
  readonly path: string;
  readonly expected: unknown;
  readonly actual: unknown;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The first field, in the key order of `expected` and then of `actual`, at which two JSON values
 * differ, or null when they are the same. Two numbers are the same when `a === b`, so 0 and -0
 * are. A path is written `settings.dt` or `variables[3].values[17]`.
 */
export function firstDifference(expected: unknown, actual: unknown, path = ''): Difference | null {
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index += 1) {
      const here = `${path}[${index}]`;
      if (index >= expected.length || index >= actual.length) return { path: here, expected: expected[index], actual: actual[index] };
      const found = firstDifference(expected[index], actual[index], here);
      if (found !== null) return found;
    }
    return null;
  }
  if (isRecord(expected) && isRecord(actual)) {
    const keys = [...Object.keys(expected), ...Object.keys(actual).filter((key) => !(key in expected))];
    for (const key of keys) {
      const here = path === '' ? key : `${path}.${key}`;
      if (!(key in expected) || !(key in actual)) return { path: here, expected: expected[key], actual: actual[key] };
      const found = firstDifference(expected[key], actual[key], here);
      if (found !== null) return found;
    }
    return null;
  }
  const same = typeof expected === 'number' && typeof actual === 'number' ? expected === actual : Object.is(expected, actual);
  return same ? null : { path, expected, actual };
}

/** A value for a message: a number as written (-0 as `-0`), `absent` for a missing field, and JSON cut to 120 characters. */
export function describeValue(value: unknown): string {
  if (value === undefined) return 'absent';
  if (typeof value === 'number') return Object.is(value, -0) ? '-0' : String(value);
  const text = JSON.stringify(value);
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

export type ReadResult = { readonly ok: true; readonly reference: JsonRecord } | { readonly ok: false; readonly message: string };

/** The fields without which the Regression_Test cannot rerun the Reference_Model with the recorded inputs, or report the version. */
const REQUIRED_FIELDS = ['engineVersion', 'overrides', 'settings', 'seed'] as const;

/**
 * Reads the text of the Reference_Run file (`undefined` when the file does not exist). A problem
 * with the file gives a message that names the file and the problem, and the command for a human.
 */
export function readReferenceRun(file: string, text: string | undefined): ReadResult {
  const problem = (what: string): ReadResult => ({
    ok: false,
    message: `The Reference_Run ${file} ${what}. A human must run ${FIXTURE_COMMAND} to create it, review it and commit it.`,
  });
  if (text === undefined) return problem('does not exist');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return problem(`is not valid JSON (${error instanceof Error ? error.message : String(error)})`);
  }
  if (!isRecord(parsed)) return problem('is not a JSON object');
  for (const field of REQUIRED_FIELDS) {
    if (parsed[field] === undefined || parsed[field] === null) return problem(`lacks ${field}`);
  }
  return { ok: true, reference: parsed };
}

/** The message of a difference between the recorded Reference_Run and a fresh run (criterion 12.9). */
export function differenceMessage(file: string, recorded: JsonRecord, fresh: JsonRecord, difference: Difference): string {
  const lines = [
    `The fresh run of the Reference_Model differs from the Reference_Run ${file}.`,
    `A human must review the change and regenerate the Reference_Run with ${FIXTURE_COMMAND}; an agent must not.`,
    `Engine_Semantics_Version: expected ${describeValue(recorded.engineVersion)} (recorded), actual ${describeValue(fresh.engineVersion)} (now).`,
    `First differing field: ${difference.path === '' ? 'the whole value' : difference.path}, expected ${describeValue(difference.expected)}, actual ${describeValue(difference.actual)}.`,
  ];
  if (recorded.engineVersion !== undefined && recorded.engineVersion === fresh.engineVersion && typeof recorded.modelHash === 'string' && recorded.modelHash === fresh.modelHash) {
    lines.push(
      'The Engine_Semantics_Version and the Model_Hash are the recorded ones, so the change alters computed values: ' +
        'increment ENGINE_SEMANTICS_VERSION in engine/src/version.ts in the same change (requirement 10.4).',
    );
  }
  return lines.join('\n');
}

/** Compares the recorded Reference_Run with a fresh run: null when they are the same, or the failure message. */
export function compareRuns(file: string, recorded: JsonRecord, fresh: JsonRecord): string | null {
  const difference = firstDifference(recorded, fresh);
  return difference === null ? null : differenceMessage(file, recorded, fresh, difference);
}
