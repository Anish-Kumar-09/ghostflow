import { describe, expect, it } from 'vitest';
import { FIXTURE_COMMAND, compareRuns, describeValue, differenceMessage, firstDifference, readReferenceRun } from './compare-run.testutil.ts';

/** A small Run_Result-like object: the comparison works on any JSON value. */
const RECORDED = {
  runId: 'run-a',
  modelHash: 'model-a',
  engineVersion: 1,
  title: 'T',
  settings: { dt: 0.5, length: 2, prtper: 1, pltper: 0 },
  seed: 0,
  overrides: [],
  variables: [{ name: 'X', values: [1, 2, 3] }],
  plot: { times: [], plots: [] },
};

/** The same run with the third value of X changed. */
function withChangedValue(base: typeof RECORDED, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...structuredClone(base), variables: [{ name: 'X', values: [1, 2, 4] }], ...overrides };
}

describe('firstDifference', () => {
  it('finds none between equal values', () => {
    expect(firstDifference(RECORDED, structuredClone(RECORDED))).toBeNull();
    expect(firstDifference('text', 'text')).toBeNull();
    expect(firstDifference(null, null)).toBeNull();
    expect(firstDifference(true, true)).toBeNull();
    expect(firstDifference([], [])).toBeNull();
    expect(firstDifference({}, {})).toBeNull();
  });

  it('treats 0 and -0 as the same number, anywhere', () => {
    expect(firstDifference(0, -0)).toBeNull();
    expect(firstDifference({ a: [0, { b: -0 }], c: -0 }, { a: [-0, { b: 0 }], c: 0 })).toBeNull();
    expect(firstDifference(1e-300, 0)).not.toBeNull();
  });

  it('gives the path, the expected value and the actual value of the first differing number', () => {
    expect(firstDifference(RECORDED, withChangedValue(RECORDED))).toEqual({ path: 'variables[0].values[2]', expected: 3, actual: 4 });
    expect(firstDifference(RECORDED, { ...RECORDED, settings: { ...RECORDED.settings, dt: 0.25 } })).toEqual({ path: 'settings.dt', expected: 0.5, actual: 0.25 });
    expect(firstDifference(1, 2)).toEqual({ path: '', expected: 1, actual: 2 });
  });

  it('goes through the fields in the key order of the expected object', () => {
    expect(firstDifference({ b: 1, a: 1 }, { a: 2, b: 2 })).toEqual({ path: 'b', expected: 1, actual: 2 });
    expect(firstDifference({ a: 1, b: 1 }, { b: 2, a: 2 })).toEqual({ path: 'a', expected: 1, actual: 2 });
  });

  it('reports a field that only one side has, and then a field that only the actual object has', () => {
    expect(firstDifference({ a: 1, extra: 5 }, { a: 1 })).toEqual({ path: 'extra', expected: 5, actual: undefined });
    expect(firstDifference({ a: 1 }, { a: 1, extra: 7 })).toEqual({ path: 'extra', expected: undefined, actual: 7 });
    expect(firstDifference({ a: 1, b: 2 }, { a: 1, c: 3 })).toEqual({ path: 'b', expected: 2, actual: undefined });
  });

  it('reports the first element that an array lacks, or has too many', () => {
    expect(firstDifference([1, 2], [1, 2, 3])).toEqual({ path: '[2]', expected: undefined, actual: 3 });
    expect(firstDifference({ a: { b: [1, 2, 3] } }, { a: { b: [1, 2] } })).toEqual({ path: 'a.b[2]', expected: 3, actual: undefined });
  });

  it('tells apart values of different kinds, and different strings', () => {
    expect(firstDifference(1, '1')).toEqual({ path: '', expected: 1, actual: '1' });
    expect(firstDifference(0, null)).toEqual({ path: '', expected: 0, actual: null });
    expect(firstDifference([], {})).toEqual({ path: '', expected: [], actual: {} });
    expect(firstDifference(true, 1)).toEqual({ path: '', expected: true, actual: 1 });
    expect(firstDifference({ title: 'a' }, { title: 'b' })).toEqual({ path: 'title', expected: 'a', actual: 'b' });
  });
});

describe('describeValue', () => {
  it('writes numbers as written, -0 as -0, a missing field as absent and other values as JSON', () => {
    expect(describeValue(0.25)).toBe('0.25');
    expect(describeValue(-0)).toBe('-0');
    expect(describeValue(0)).toBe('0');
    expect(describeValue(undefined)).toBe('absent');
    expect(describeValue('text')).toBe('"text"');
    expect(describeValue(null)).toBe('null');
    expect(describeValue({ a: [1, 2] })).toBe('{"a":[1,2]}');
  });

  it('cuts long JSON to 120 characters, ending in three points', () => {
    const text = describeValue(Array.from({ length: 200 }, (_, i) => i));
    expect(text).toHaveLength(120);
    expect(text.endsWith('...')).toBe(true);
    expect(text.startsWith('[0,1,2,3')).toBe(true);
  });
});

describe('readReferenceRun (the file problems of criterion 12.9)', () => {
  const FILE = 'engine/fixtures/workforce-inventory.run.json';

  /** The message of a problem: it names the file and the problem, and gives the command for a human. */
  function problemOf(text: string | undefined): string {
    const result = readReferenceRun(FILE, text);
    if (result.ok) throw new Error('expected a problem');
    expect(result.message, 'names the file').toContain(FILE);
    expect(result.message, 'gives the command').toContain(FIXTURE_COMMAND);
    return result.message;
  }

  it('reports a file that does not exist', () => {
    expect(problemOf(undefined)).toContain('does not exist');
  });

  it('reports text that is not valid JSON', () => {
    expect(problemOf('{')).toContain('is not valid JSON');
    expect(problemOf('')).toContain('is not valid JSON');
    expect(problemOf('{"engineVersion": 1,}')).toContain('is not valid JSON');
  });

  it('reports JSON that is not an object', () => {
    for (const text of ['[]', 'null', '42', '"text"', 'true']) expect(problemOf(text), text).toContain('is not a JSON object');
  });

  it('reports each missing field of engineVersion, overrides, settings and seed, and counts null as missing', () => {
    const complete = { engineVersion: 1, overrides: [], settings: { dt: 1, length: 1, prtper: 0, pltper: 0 }, seed: 0, runId: 'r' };
    for (const field of ['engineVersion', 'overrides', 'settings', 'seed'] as const) {
      const { [field]: _removed, ...without } = complete;
      expect(problemOf(JSON.stringify(without)), field).toContain(`lacks ${field}`);
      expect(problemOf(JSON.stringify({ ...complete, [field]: null })), field).toContain(`lacks ${field}`);
    }
    expect(problemOf('{}')).toContain('lacks engineVersion'); // the first missing field is the one named
  });

  it('returns the recorded object, with every field, when the file has what the Regression_Test needs', () => {
    const complete = { engineVersion: 1, overrides: [], settings: { dt: 1, length: 1, prtper: 0, pltper: 0 }, seed: 0, runId: 'r', extra: [1] };
    expect(readReferenceRun(FILE, JSON.stringify(complete, null, 2) + '\n')).toEqual({ ok: true, reference: complete });
    // A Model_Hash or a title is not needed to rerun the model, so a file without them is not a file problem.
    expect(readReferenceRun(FILE, '{"engineVersion":1,"overrides":[],"settings":{},"seed":0}').ok).toBe(true);
  });
});

describe('differenceMessage and compareRuns (the difference of criterion 12.9)', () => {
  const FILE = 'engine/fixtures/workforce-inventory.run.json';

  it('gives null for runs that are the same, including 0 against -0', () => {
    expect(compareRuns(FILE, RECORDED, structuredClone(RECORDED))).toBeNull();
    expect(compareRuns(FILE, { ...RECORDED, variables: [{ name: 'X', values: [0, -0] }] }, { ...RECORDED, variables: [{ name: 'X', values: [-0, 0] }] })).toBeNull();
  });

  it('states that a human must review and regenerate, both versions and the first differing field, when the version has changed', () => {
    const message = compareRuns(FILE, RECORDED, withChangedValue(RECORDED, { engineVersion: 2 }));
    expect(message).not.toBeNull();
    expect(message).toContain(FILE);
    expect(message).toContain(`A human must review the change and regenerate the Reference_Run with ${FIXTURE_COMMAND}`);
    expect(message).toContain('Engine_Semantics_Version: expected 1 (recorded), actual 2 (now).');
    expect(message).toContain('First differing field: engineVersion, expected 1, actual 2.'); // engineVersion comes before the values in the recorded key order
    expect(message).not.toContain('ENGINE_SEMANTICS_VERSION');
  });

  it('names the first differing field with both values when only a value has changed, and then says the version must be incremented', () => {
    const message = compareRuns(FILE, RECORDED, withChangedValue(RECORDED));
    expect(message).toContain('Engine_Semantics_Version: expected 1 (recorded), actual 1 (now).');
    expect(message).toContain('First differing field: variables[0].values[2], expected 3, actual 4.');
    expect(message).toContain('the change alters computed values');
    expect(message).toContain('increment ENGINE_SEMANTICS_VERSION in engine/src/version.ts');
    expect(message).toContain('(requirement 10.4)');
  });

  it('does not ask for an increment when the Model_Hash has changed, or when the recorded run has no Model_Hash', () => {
    const otherModel = compareRuns(FILE, RECORDED, withChangedValue(RECORDED, { modelHash: 'model-b' }));
    expect(otherModel).toContain('First differing field: modelHash, expected "model-a", actual "model-b".');
    expect(otherModel).not.toContain('ENGINE_SEMANTICS_VERSION');
    const { modelHash: _modelHash, ...withoutHash } = RECORDED;
    const noHash = compareRuns(FILE, withoutHash, structuredClone(RECORDED)); // the fresh run has the field that the recorded one lacks
    expect(noHash).toContain('First differing field: modelHash, expected absent, actual "model-a".');
    expect(noHash).not.toContain('ENGINE_SEMANTICS_VERSION');
  });

  it('shows -0 as -0 and an absent field as absent, and names a difference at the root as the whole value', () => {
    expect(differenceMessage(FILE, RECORDED, RECORDED, { path: 'a', expected: -0, actual: undefined })).toContain('expected -0, actual absent.');
    expect(differenceMessage(FILE, RECORDED, RECORDED, { path: '', expected: 1, actual: 2 })).toContain('First differing field: the whole value, expected 1, actual 2.');
  });
});
