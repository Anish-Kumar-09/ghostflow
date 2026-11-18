import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parse } from '../parse/parse.ts';
import { modelOf } from '../testing/base-model.testutil.ts';
import { deepEqual } from '../testing/deep-equal.testutil.ts';
import { createNoise } from './noise.ts';
import { run } from './run.ts';
import type { RunError, RunOptions, RunResult } from './types.ts';

const SPEC = 'SPEC DT=1/LENGTH=4/PRTPER=0/PLTPER=0 (UNITS: week)';

/** A model text: a title, the SPEC Statement (the default one unless `spec` is given) and the lines. */
function text(lines: readonly string[], spec = SPEC): string {
  return ['*RUN TEST', spec, ...lines].join('\n');
}

function succeeded(modelText: string, options?: RunOptions): RunResult {
  const outcome = run(modelOf(modelText), options);
  if (!outcome.ok) throw new Error(`expected a Run_Result: ${JSON.stringify(outcome.error)}`);
  return outcome.result;
}

function failed(modelText: string, options?: RunOptions): RunError {
  const outcome = run(modelOf(modelText), options);
  if (outcome.ok) throw new Error('expected a Run_Error');
  return outcome.error;
}

function values(result: RunResult, name: string): readonly number[] {
  return result.variables.find((variable) => variable.name === name)?.values ?? [];
}

function constantValue(result: RunResult, name: string): number | undefined {
  return result.constants.find((constant) => constant.name === name)?.value;
}

/** The first `count` NOISE values of a Seed. */
function noiseValues(seed: number, count: number): number[] {
  const next = createNoise(seed);
  return Array.from({ length: count }, () => next());
}

const BASE = text([
  'C RATE=5 (UNITS: items/week)',
  'L INV.K=INV.J+(DT)(IN.JK) (UNITS: items)',
  'N INV=100 (UNITS: items)',
  'R IN.KL=RATE (UNITS: items/week)',
]);

describe('checks before step 0 (requirements 7.1 to 7.4, 7.8)', () => {
  it('returns the Run_Error of the first failing check before it computes anything', () => {
    expect(failed(BASE, { dt: Number.NaN, seed: 'x' as never, overrides: { nope: 1 } }).code).toBe('R_SETTINGS');
    expect(failed(BASE, { seed: 'x' as never, overrides: { nope: 1 } }).code).toBe('R_SEED');
    expect(failed(BASE, { overrides: { nope: 1 } }).code).toBe('R_OVERRIDE');
    // A model that would fail at step 0 still reports the failing option first.
    const bad = text(['C X=1E400 (UNITS: items)']);
    expect(failed(bad, { seed: -1 }).code).toBe('R_SEED');
    expect(failed(bad).code).toBe('R_NON_FINITE');
  });

  it('uses the SPEC settings, and the caller settings in place of them', () => {
    expect(succeeded(BASE).settings).toEqual({ dt: 1, length: 4, prtper: 0, pltper: 0 });
    const changed = succeeded(BASE, { dt: 0.5, length: 3, prtper: 1 });
    expect(changed.settings).toEqual({ dt: 0.5, length: 3, prtper: 1, pltper: 0 });
    expect(changed.time).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3]);
    expect(values(changed, 'INV')).toEqual([100, 102.5, 105, 107.5, 110, 112.5, 115]); // DT is the caller's in every Equation
  });
});

describe('time and steps (requirements 7.1 and 8.1)', () => {
  it('computes TIME at step k as k × DT, and takes LENGTH 0.3 with DT 0.1 as 3 steps while keeping LENGTH 0.3', () => {
    const result = succeeded(BASE, { dt: 0.1, length: 0.3, prtper: 0, pltper: 0 });
    expect(result.time).toHaveLength(4);
    expect(result.time).toEqual([0, 1, 2, 3].map((k) => k * 0.1));
    expect(result.time[3]).toBe(0.30000000000000004);
    expect(result.settings.length).toBe(0.3);
    expect(values(result, 'INV')).toHaveLength(4);
  });

  it('runs the largest allowed number of steps', () => {
    const result = succeeded(BASE, { length: 100000 });
    expect(result.time).toHaveLength(100001);
    expect(values(result, 'INV')[100000]).toBe(100 + 5 * 100000);
  });
});

describe('what each step computes (criteria 8.1 to 8.5)', () => {
  it('records a Level from the Rate values of the step before, and a Rate as its .KL value', () => {
    const result = succeeded(BASE);
    expect(values(result, 'INV')).toEqual([100, 105, 110, 115, 120]);
    expect(values(result, 'IN')).toEqual([5, 5, 5, 5, 5]);
  });

  it('reads .JK at step 0 as the initial value of the Rate, and later as the recorded value of the step before', () => {
    const result = succeeded(
      text([
        'C RATE=5 (UNITS: items/week)',
        'C W=1 (UNITS: week)',
        'L INV.K=INV.J+(DT)(IN.JK) (UNITS: items)',
        'N INV=100 (UNITS: items)',
        'R IN.KL=RATE*TIME.K/W (UNITS: items/week)',
        'N IN=7 (UNITS: items/week)',
        'A SEEN.K=IN.JK (UNITS: items/week)',
      ]),
    );
    expect(values(result, 'IN')).toEqual([0, 5, 10, 15, 20]);
    expect(values(result, 'SEEN')).toEqual([7, 0, 5, 10, 15]);
    expect(values(result, 'INV')).toEqual([100, 100, 105, 115, 130]);
  });

  it('reads an unsubscripted Name in an N Equation as a step-0 value or an initial value', () => {
    const result = succeeded(
      text([
        'C ONE=1 (UNITS: items)',
        'C W=1 (UNITS: week)',
        'A BASE.K=ONE*3 (UNITS: items)',
        'L INV.K=INV.J+(DT)(IN.JK) (UNITS: items)',
        'N INV=BASE*2 (UNITS: items)',
        'R IN.KL=ONE/W (UNITS: items/week)',
        'N IN=INV/W (UNITS: items/week)',
        'A SEEN.K=IN.JK (UNITS: items/week)',
      ]),
    );
    expect(values(result, 'BASE')).toEqual([3, 3, 3, 3, 3]);
    expect(values(result, 'INV')).toEqual([6, 7, 8, 9, 10]);
    expect(values(result, 'IN')).toEqual([1, 1, 1, 1, 1]);
    expect(values(result, 'SEEN')).toEqual([6, 1, 1, 1, 1]);
  });

  it('computes the Levels first, then the Auxiliaries in the Auxiliary_Order, then the Rates', () => {
    const model = modelOf(
      text([
        'C SIXTEEN=16 (UNITS: week)',
        'A TOTAL.K=BASE.K*2 (UNITS: items)',
        'A BASE.K=INV.K (UNITS: items)',
        'L INV.K=INV.J+(DT)(IN.JK) (UNITS: items)',
        'N INV=16 (UNITS: items)',
        'R IN.KL=TOTAL.K/SIXTEEN (UNITS: items/week)',
      ]),
    );
    expect(model.auxiliaryOrder).toEqual(['BASE', 'TOTAL']);
    const outcome = run(model);
    if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
    // The Level adds the Rate of the step before; the Rate reads the Auxiliary of its own step.
    expect(values(outcome.result, 'INV')).toEqual([16, 18, 20.25, 22.78125, 25.62890625]);
    expect(values(outcome.result, 'BASE')).toEqual([16, 18, 20.25, 22.78125, 25.62890625]);
    expect(values(outcome.result, 'TOTAL')).toEqual([32, 36, 40.5, 45.5625, 51.2578125]);
    expect(values(outcome.result, 'IN')).toEqual([2, 2.25, 2.53125, 2.84765625, 3.20361328125]);
  });

  it('does not clamp a Level: N X=1 with a Rate of 2 and DT 1 gives -1 at step 1', () => {
    const result = succeeded(
      text(['R OUT.KL=2 (UNITS: items/week)', 'L X.K=X.J+(DT)(-OUT.JK) (UNITS: items)', 'N X=1 (UNITS: items)'], 'SPEC DT=1/LENGTH=2/PRTPER=0/PLTPER=0 (UNITS: week)'),
    );
    expect(values(result, 'X')).toEqual([1, -1, -3]);
    expect(values(result, 'OUT')).toEqual([2, 2, 2]);
  });
});

describe('NOISE draws (criteria 8.2, 9.8 and 9.9)', () => {
  it('draws once at step 0 for a Rate without an N Equation, which also gives its initial value', () => {
    const result = succeeded(
      text(['C RATE=5 (UNITS: items/week)', 'R NOISY.KL=NOISE()*RATE (UNITS: items/week)', 'A SEEN.K=NOISY.JK (UNITS: items/week)']),
    );
    const [n0, n1, n2, n3, n4] = noiseValues(0, 5);
    expect(values(result, 'NOISY')).toEqual([n0! * 5, n1! * 5, n2! * 5, n3! * 5, n4! * 5]);
    expect(values(result, 'SEEN')).toEqual([n0! * 5, n0! * 5, n1! * 5, n2! * 5, n3! * 5]);
  });

  it('draws the calls of one Equation in column order and the Equations in dependency order at step 0 and in the Auxiliary_Order after', () => {
    const result = succeeded(
      text(['A LEFT.K=NOISE()-NOISE() (UNITS: 1)', 'A SUM.K=NOISE()+BASE.K (UNITS: 1)', 'A BASE.K=NOISE() (UNITS: 1)'], 'SPEC DT=1/LENGTH=1/PRTPER=0/PLTPER=0 (UNITS: week)'),
    );
    const n = noiseValues(0, 8) as [number, number, number, number, number, number, number, number];
    // Step 0: LEFT draws n0 and n1 (left to right), BASE draws n2, SUM draws n3. Step 1 follows the same order.
    expect(values(result, 'LEFT')).toEqual([n[0] - n[1], n[4] - n[5]]);
    expect(values(result, 'BASE')).toEqual([n[2], n[6]]);
    expect(values(result, 'SUM')).toEqual([n[3] + n[2], n[7] + n[6]]);
  });

  it('draws for the Auxiliaries before the Rates from step 1 on', () => {
    const result = succeeded(
      text(['C RATE=5 (UNITS: items/week)', 'R MIX.KL=NOISE()*RATE (UNITS: items/week)', 'A AUXN.K=NOISE() (UNITS: 1)'], 'SPEC DT=1/LENGTH=2/PRTPER=0/PLTPER=0 (UNITS: week)'),
    );
    const n = noiseValues(0, 6) as [number, number, number, number, number, number];
    // Step 0: the Rate comes first by its line (n0), then the Auxiliary (n1). After that the Auxiliary draws first.
    expect(values(result, 'MIX')).toEqual([n[0] * 5, n[3] * 5, n[5] * 5]);
    expect(values(result, 'AUXN')).toEqual([n[1], n[2], n[4]]);
  });

  it('gives the same values for the same Seed, and other values for another Seed', () => {
    const model = text(['A DRAW.K=NOISE() (UNITS: 1)']);
    expect(succeeded(model, { seed: 5 })).toEqual(succeeded(model, { seed: 5 }));
    expect(values(succeeded(model, { seed: 5 }), 'DRAW')).toEqual(noiseValues(5, 5));
    expect(values(succeeded(model, { seed: 6 }), 'DRAW')).not.toEqual(values(succeeded(model, { seed: 5 }), 'DRAW'));
    expect(values(succeeded(model), 'DRAW')).toEqual(noiseValues(0, 5));
  });
});

describe('stopping on a value that is not finite (criterion 8.6)', () => {
  it('stops at Step 0 on a constant that is not finite, naming the constant and its line', () => {
    const error = failed(text(['C ONE=1 (UNITS: items)', 'C X=1E400 (UNITS: items)']));
    expect(error).toMatchObject({ code: 'R_NON_FINITE', name: 'X', line: 4, step: 0, time: 0 });
  });

  it('stops at the first Equation, in evaluation order, whose right side is not finite, with its Step and TIME', () => {
    const lines = [
      'C ONE=1 (UNITS: items)',
      'R DROP.KL=1 (UNITS: items/week)',
      'L DEN.K=DEN.J+(DT)(-DROP.JK) (UNITS: items)',
      'N DEN=2 (UNITS: items)',
      'A RATIO.K=ONE/DEN.K (UNITS: 1)',
    ];
    const error = failed(text(lines, 'SPEC DT=0.5/LENGTH=3/PRTPER=0/PLTPER=0 (UNITS: week)'));
    // DEN is 2, 1.5, 1, 0.5, 0 at steps 0 to 4: RATIO divides by 0 at step 4, TIME 2.
    expect(error).toMatchObject({ code: 'R_NON_FINITE', name: 'RATIO', line: 7, step: 4, time: 2 });
    expect(error.message).toContain('Infinity');
  });

  it('does not stop on a non-finite value that does not become the result', () => {
    const lines = ['C ZERO=0 (UNITS: items)', 'C ONE=1 (UNITS: items)'];
    const guarded = succeeded(text([...lines, 'A SAFE.K=SWITCH(0,ONE/ZERO,ZERO) (UNITS: 1)']));
    expect(values(guarded, 'SAFE')).toEqual([0, 0, 0, 0, 0]);
    const unguarded = failed(text([...lines, 'A BAD.K=SWITCH(0,ONE/ZERO,ONE) (UNITS: 1)']));
    expect(unguarded).toMatchObject({ code: 'R_NON_FINITE', name: 'BAD', step: 0 });
  });
});

describe('MIN, MAX, CLIP and SWITCH (criterion 9.1)', () => {
  it('evaluates each on both sides of its condition', () => {
    const result = succeeded(
      text(
        [
          'C LOW=3 (UNITS: items)',
          'C HIGH=5 (UNITS: items)',
          'C ZERO=0 (UNITS: items)',
          'A MIN1.K=MIN(LOW,HIGH) (UNITS: items)',
          'A MIN2.K=MIN(HIGH,LOW) (UNITS: items)',
          'A MAX1.K=MAX(LOW,HIGH) (UNITS: items)',
          'A MAX2.K=MAX(HIGH,LOW) (UNITS: items)',
          'A CLIP1.K=CLIP(LOW,HIGH,HIGH,LOW) (UNITS: items)',
          'A CLIP2.K=CLIP(LOW,HIGH,LOW,HIGH) (UNITS: items)',
          'A CLIP3.K=CLIP(LOW,HIGH,LOW,LOW) (UNITS: items)',
          'A SWITCH1.K=SWITCH(LOW,HIGH,ZERO) (UNITS: items)',
          'A SWITCH2.K=SWITCH(LOW,HIGH,HIGH) (UNITS: items)',
          'A SWITCH3.K=SWITCH(LOW,HIGH,-ZERO) (UNITS: items)',
        ],
        'SPEC DT=1/LENGTH=1/PRTPER=0/PLTPER=0 (UNITS: week)',
      ),
    );
    const expected: Record<string, number> = {
      MIN1: 3, MIN2: 3, MAX1: 5, MAX2: 5, // MIN returns P when P <= Q, MAX returns P when P >= Q
      CLIP1: 3, CLIP2: 5, CLIP3: 3, // CLIP returns P when R >= S, and Q otherwise
      SWITCH1: 3, SWITCH2: 5, SWITCH3: 3, // SWITCH returns P when R is 0 (also -0), and Q otherwise
    };
    for (const [name, value] of Object.entries(expected)) expect(values(result, name), name).toEqual([value, value]);
  });
});

describe('overrides (requirement 7.7)', () => {
  const MODEL = text([
    'C DEVS=10 (UNITS: items)',
    'C W=1 (UNITS: week)',
    'N BASE=DEVS*2 (UNITS: items)',
    'L INV.K=INV.J+(DT)(IN.JK) (UNITS: items)',
    'N INV=DEVS (UNITS: items)',
    'R IN.KL=BASE/W (UNITS: items/week)',
  ]);

  it('runs with the Model_Text values when there are no overrides', () => {
    const result = succeeded(MODEL);
    expect(values(result, 'INV')).toEqual([10, 30, 50, 70, 90]);
    expect(result.overrides).toEqual([]);
    expect(result.constants.map((c) => `${c.name}:${c.kind}:${c.value}`)).toEqual(['DEVS:given:10', 'W:given:1', 'BASE:computed:20']);
  });

  it('applies an override in the N Equation of a Level, in a Computed_Constant that uses it, and in every reference', () => {
    const result = succeeded(MODEL, { overrides: { DEVS: 12 } });
    expect(result.constants.map((c) => `${c.name}:${c.value}`)).toEqual(['DEVS:12', 'W:1', 'BASE:24']);
    expect(values(result, 'INV')).toEqual([12, 36, 60, 84, 108]);
    expect(result.overrides).toEqual([{ name: 'DEVS', value: 12 }]);
  });

  it('uses 0 for an override of -0, and gives the same result as an override of 0', () => {
    const negative = succeeded(MODEL, { overrides: { DEVS: -0 } });
    expect(Object.is(constantValue(negative, 'DEVS'), 0)).toBe(true);
    expect(Object.is(negative.overrides[0]?.value, 0)).toBe(true);
    expect(JSON.stringify(negative)).toBe(JSON.stringify(succeeded(MODEL, { overrides: { DEVS: 0 } })));
  });

  it('leaves the Model_Text values for a run without overrides after one with overrides', () => {
    const before = JSON.stringify(succeeded(MODEL));
    succeeded(MODEL, { overrides: { DEVS: 12 } });
    expect(JSON.stringify(succeeded(MODEL))).toBe(before);
  });
});

describe('the Run_Result (criterion 10.6)', () => {
  const MODEL = text(
    [
      'C B1=2 (UNITS:   ITEMS  )',
      'C A1=3 (UNITS: items/week)',
      'N SUMC=A1+A1 (UNITS: items/week)',
      'L INV.K=INV.J+(DT)(OUT.JK) (UNITS: ITEMS)',
      'N INV=B1 (UNITS: items)',
      'R OUT.KL=A1 (UNITS: items/week)',
      'A HALF.K=INV.K/2 (UNITS: items)',
    ],
    'SPEC DT=0.5/LENGTH=2/PRTPER=1/PLTPER=1 (UNITS: Week)',
  );

  it('holds the identity, settings, series and constants, with the units as written', () => {
    const model = modelOf(MODEL);
    const outcome = run(model, { seed: 3, overrides: { B1: 4, A1: 1 } });
    if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
    const { result } = outcome;

    const modelHash = createHash('sha256').update(model.normalizedText, 'utf8').digest('hex');
    const canonical = `${modelHash}\nENGINE=1\nDT=0.5\nLENGTH=2\nPRTPER=1\nPLTPER=1\nSEED=3\nA1=1\nB1=4\n`;
    expect(result.modelHash).toBe(modelHash);
    expect(result.runId).toBe(createHash('sha256').update(canonical, 'utf8').digest('hex'));
    expect(result.engineVersion).toBe(1);
    expect(result.title).toBe('RUN TEST');
    expect(result.settings).toEqual({ dt: 0.5, length: 2, prtper: 1, pltper: 1 });
    expect(result.timeUnit).toBe('week');
    expect(result.seed).toBe(3);
    expect(result.overrides).toEqual([{ name: 'A1', value: 1 }, { name: 'B1', value: 4 }]);
    expect(result.time).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(result.variables).toEqual([
      { name: 'INV', kind: 'level', units: 'ITEMS', values: [4, 4.5, 5, 5.5, 6] },
      { name: 'OUT', kind: 'rate', units: 'items/week', values: [1, 1, 1, 1, 1] },
      { name: 'HALF', kind: 'auxiliary', units: 'items', values: [2, 2.25, 2.5, 2.75, 3] },
    ]);
    expect(result.constants).toEqual([
      { name: 'B1', kind: 'given', units: 'ITEMS', value: 4 },
      { name: 'A1', kind: 'given', units: 'items/week', value: 1 },
      { name: 'SUMC', kind: 'computed', units: 'items/week', value: 2 },
    ]);
  });

  it('writes the fields in the order of the design, so that JSON.stringify gives the key order', () => {
    const result = succeeded(MODEL);
    expect(Object.keys(result)).toEqual([
      'runId',
      'modelHash',
      'engineVersion',
      'title',
      'settings',
      'timeUnit',
      'seed',
      'overrides',
      'time',
      'variables',
      'constants',
      'print',
      'plot',
    ]);
    expect(Object.keys(result.print)).toEqual(['names', 'rows']);
    expect(Object.keys(result.plot)).toEqual(['times', 'plots']);
    expect(Object.keys(result.settings)).toEqual(['dt', 'length', 'prtper', 'pltper']);
    expect(Object.keys(result.variables[0] ?? {})).toEqual(['name', 'kind', 'units', 'values']);
    expect(Object.keys(result.constants[0] ?? {})).toEqual(['name', 'kind', 'units', 'value']);
  });

  it('gives the Run_Result and Run_ID of Seed 0 when the Seed is absent or undefined', () => {
    const withSeed = JSON.stringify(succeeded(MODEL, { seed: 0 }));
    expect(JSON.stringify(succeeded(MODEL))).toBe(withSeed);
    expect(JSON.stringify(succeeded(MODEL, { seed: undefined }))).toBe(withSeed);
    expect(succeeded(MODEL, { seed: 1 }).runId).not.toBe(succeeded(MODEL).runId);
  });

  it('gives a different Run_ID for a different model, setting or override', () => {
    const ids = [
      succeeded(MODEL).runId,
      succeeded(MODEL, { dt: 0.25 }).runId,
      succeeded(MODEL, { overrides: { A1: 3 } }).runId,
      succeeded(MODEL.replace('A1=3', 'A1=4')).runId,
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('the arguments (requirements 1.3 and 1.5)', () => {
  it('accepts a model only as a Checked_Model: an AST or a text is a type error', () => {
    const parsed = parse(BASE);
    if (!parsed.ok) throw new Error('parse');
    const typeErrors = () => {
      // @ts-expect-error an AST is not a Checked_Model
      run(parsed.ast);
      // @ts-expect-error a Model_Text is not a Checked_Model
      run(BASE);
    };
    expect(typeof typeErrors).toBe('function'); // never called: the point is that `tsc` accepts only the expected errors
  });

  it('does not change the Checked_Model or the options', () => {
    const model = modelOf(BASE);
    const options = { dt: 0.5, seed: 9, overrides: { RATE: 6 } };
    const modelCopy = structuredClone(model);
    const optionsCopy = structuredClone(options);
    run(model, options);
    run(model, { overrides: { nope: 1 } });
    expect(deepEqual(model, modelCopy)).toBe(true);
    expect(deepEqual(options, optionsCopy)).toBe(true);
  });

  it('gives the same outcome for a repeat, whether it reuses the model and options or rebuilds them', () => {
    const model = modelOf(BASE);
    const options = { seed: 4, overrides: { RATE: 6 } };
    const first = JSON.stringify(run(model, options));
    run(modelOf(BASE), { seed: 99 });
    expect(JSON.stringify(run(model, options))).toBe(first);
    expect(JSON.stringify(run(modelOf(BASE), { seed: 4, overrides: { RATE: 6 } }))).toBe(first);
  });
});
