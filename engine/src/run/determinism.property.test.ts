import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { arbModel, arbOverrideChoices, arbSeed, arbSettings, overridesFor } from '../testing/arb-model.testutil.ts';
import { modelOf } from '../testing/base-model.testutil.ts';
import { run } from './run.ts';

/** One input of `run`: a generated model that may call NOISE, with its Run_Settings, Seed and a choice of overrides. */
const arbInput = fc.record({
  generated: arbModel({ noise: true }),
  settings: arbSettings,
  seed: arbSeed,
  choices: arbOverrideChoices,
});

describe('Run properties', () => {
  // Feature: dynamo-interpreter, Property 10: Determinism
  it('Property 10: Determinism', () => {
    // Validates: Requirements 10.5
    let noisy = 0;
    fc.assert(
      fc.property(arbInput, arbInput, (x, y) => {
        const model = modelOf(x.generated.text);
        const options = { ...x.settings, seed: x.seed, overrides: overridesFor(x.generated.givenConstants, x.choices) };
        const outcome = run(model, options);
        const first = JSON.stringify(outcome); // a Run_Result or a Run_Error, with every field

        // Another run, of any other input, comes between X and its repeats.
        run(modelOf(y.generated.text), { ...y.settings, seed: y.seed, overrides: overridesFor(y.generated.givenConstants, y.choices) });

        // A repeat that reuses the Checked_Model, the Override_Set and the settings objects of X.
        expect(JSON.stringify(run(model, options))).toBe(first);

        // A repeat on new objects, rebuilt from the same Model_Text and values.
        const rebuilt = {
          ...structuredClone(x.settings),
          seed: x.seed,
          overrides: overridesFor(x.generated.givenConstants, structuredClone(x.choices)),
        };
        expect(JSON.stringify(run(modelOf(x.generated.text), rebuilt))).toBe(first);

        if (outcome.ok && x.generated.text.includes('NOISE()')) noisy += 1;
      }),
      { numRuns: 100 },
    );
    // Some of the runs that were repeated drew NOISE values, so the Seed's generator was tested too.
    expect(noisy).toBeGreaterThan(0);
    // 100 runs take about 1 s alone and over 5 s when the whole suite runs in parallel, so the 5 s default is too tight.
  }, 30_000);
});
