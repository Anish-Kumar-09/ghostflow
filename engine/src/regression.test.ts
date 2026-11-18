import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { check } from './check/check.ts';
import type { CheckedModel } from './check/checked-model.ts';
import { parse } from './parse/parse.ts';
import { run } from './run/run.ts';
import type { RunOptions } from './run/types.ts';
import { compareRuns, readReferenceRun } from './testing/compare-run.testutil.ts';

/**
 * The Regression_Test (requirements 10.4, 12.8, 12.9 and 12.10). It reads the Reference_Run
 * from `engine/fixtures/` (read only), reruns the Reference_Model with the recorded Override_Set,
 * Run_Settings and Seed, and compares every field. An agent never writes that file.
 */

const FIXTURE_NAME = 'workforce-inventory.run.json';
const FIXTURE = new URL(`../fixtures/${FIXTURE_NAME}`, import.meta.url);
const FIXTURE_PATH = `engine/fixtures/${FIXTURE_NAME}`;
const MODEL_URL = new URL('../models/workforce-inventory.dyn', import.meta.url);

/** The Reference_Run text, or undefined when the file does not exist. */
function fixtureText(): string | undefined {
  return existsSync(FIXTURE) ? readFileSync(FIXTURE, 'utf8') : undefined;
}

function referenceModel(): CheckedModel {
  const parsed = parse(readFileSync(MODEL_URL, 'utf8'));
  if (!parsed.ok) throw new Error(`the Reference_Model has Parser Diagnostics: ${JSON.stringify(parsed.diagnostics)}`);
  const checked = check(parsed);
  if (!checked.ok) throw new Error(`the Reference_Model has Checker Diagnostics: ${JSON.stringify(checked.diagnostics)}`);
  return checked.model;
}

describe('the Regression_Test (requirements 12.8, 12.9 and 12.10)', () => {
  it('finds a well-formed Reference_Run at engine/fixtures', () => {
    const loaded = readReferenceRun(FIXTURE_PATH, fixtureText());
    if (!loaded.ok) throw new Error(loaded.message);
  });

  it('reproduces the Reference_Run field by field', () => {
    const loaded = readReferenceRun(FIXTURE_PATH, fixtureText());
    if (!loaded.ok) throw new Error(loaded.message);
    const recorded = loaded.reference;

    const options: RunOptions = {
      dt: (recorded.settings as { dt: number }).dt,
      length: (recorded.settings as { length: number }).length,
      prtper: (recorded.settings as { prtper: number }).prtper,
      pltper: (recorded.settings as { pltper: number }).pltper,
      seed: recorded.seed as number,
      overrides: Object.fromEntries(
        (recorded.overrides as readonly { name: string; value: number }[]).map((entry) => [entry.name, entry.value] as const),
      ),
    };
    const outcome = run(referenceModel(), options);
    if (!outcome.ok) throw new Error(`the Reference_Model run returned the Run_Error ${JSON.stringify(outcome.error)}`);

    // The fresh run goes through JSON, as the file does, so both sides are plain JSON values.
    const fresh = JSON.parse(JSON.stringify(outcome.result)) as Record<string, unknown>;
    const failure = compareRuns(FIXTURE_PATH, recorded, fresh);
    if (failure !== null) throw new Error(failure);
    expect(failure).toBeNull();
  });
});
