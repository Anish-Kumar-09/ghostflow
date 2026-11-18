import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { listGivenConstants } from '../check/given-constants.ts';
import { arbModel, arbOverrideChoices, arbSeed, arbSettings, overridesFor } from '../testing/arb-model.testutil.ts';
import { modelOf } from '../testing/base-model.testutil.ts';
import { deepEqual } from '../testing/deep-equal.testutil.ts';
import { run } from './run.ts';
import type { RunOutcome, RunResult } from './types.ts';

function constantValue(result: RunResult, name: string): number | undefined {
  return result.constants.find((constant) => constant.name === name)?.value;
}

/** What a run gave, for a comparison that sees every field: the JSON of a Run_Result, or the code and message of a Run_Error. */
function outcomeText(outcome: RunOutcome): string {
  return outcome.ok ? JSON.stringify(outcome.result) : JSON.stringify({ code: outcome.error.code, message: outcome.error.message });
}

describe('Run properties', () => {
  // Feature: dynamo-interpreter, Property 7: Override isolation
  it('Property 7: Override isolation', () => {
    // Validates: Requirements 7.9, 1.5
    fc.assert(
      fc.property(arbModel(), arbSettings, arbSeed, arbOverrideChoices, (generated, settings, seed, choices) => {
        const model = modelOf(generated.text);
        const overrides = overridesFor(generated.givenConstants, choices);
        const options = { ...settings, seed };

        const modelBefore = structuredClone(model);
        const overridesBefore = structuredClone(overrides);
        const before = run(model, options);
        const withOverrides = run(model, { ...options, overrides });
        const after = run(model, options);

        // The AST, the Checked_Model (which holds the AST) and the Override_Set are as they were.
        expect(deepEqual(model, modelBefore)).toBe(true);
        expect(deepEqual(overrides, overridesBefore)).toBe(true);

        // A later run without overrides gives the outcome that an earlier one gave.
        expect(outcomeText(after)).toBe(outcomeText(before));

        if (!withOverrides.ok) return;
        const result = withOverrides.result;

        // Every Given_Constant has its override, or else its Model_Text value.
        for (const entry of listGivenConstants(model)) {
          const expected = entry.name in overrides ? (overrides[entry.name] === 0 ? 0 : overrides[entry.name]) : entry.value;
          expect(Object.is(constantValue(result, entry.name), expected), `${entry.name} is ${String(constantValue(result, entry.name))}, expected ${String(expected)}`).toBe(true);
        }

        // A Computed_Constant that depends on no overridden Given_Constant, directly or through others, has its value without overrides.
        const affected = new Set(Object.keys(overrides));
        for (const computed of generated.computedConstants) {
          if (computed.dependsOn.some((name) => affected.has(name))) {
            affected.add(computed.name);
          } else if (before.ok) {
            const reported = constantValue(result, computed.name);
            expect(Object.is(reported, constantValue(before.result, computed.name)), `${computed.name} is ${String(reported)}`).toBe(true);
          }
        }

        // The overrides are in the Run_Result, in code-unit order, with -0 as 0.
        expect(result.overrides.map((entry) => entry.name)).toEqual(Object.keys(overrides).sort());
        for (const entry of result.overrides) expect(Object.is(entry.value, entry.value === 0 ? 0 : entry.value)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
