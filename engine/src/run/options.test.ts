import { describe, expect, it } from 'vitest';
import { modelOf } from '../testing/base-model.testutil.ts';
import { deepEqual } from '../testing/deep-equal.testutil.ts';
import { MAX_SEED, MAX_STEPS, resolveOptions } from './options.ts';
import type { RunError } from './types.ts';

const MODEL = modelOf(
  [
    '*OPTIONS',
    'SPEC DT=0.25/LENGTH=10/PRTPER=2/PLTPER=1 (UNITS: week)',
    'C DEVS=10 (UNITS: items/week)',
    'C CAP=4 (UNITS: items/week)',
    'N SPARE=DEVS*2 (UNITS: items/week)',
    'T TB=0/1/2 (UNITS: 1)',
    'L INV.K=INV.J+(DT)(IN.JK) (UNITS: items)',
    'N INV=100 (UNITS: items)',
    'R IN.KL=MIN(DEVS,CAP) (UNITS: items/week)',
  ].join('\n'),
);

const BARE_MODEL = modelOf(
  [
    'SPEC DT=1/LENGTH=4/PRTPER=0/PLTPER=0 (UNITS: week)',
    'L INV.K=INV.J+(DT)(IN.JK) (UNITS: items)',
    'N INV=0 (UNITS: items)',
    'R IN.KL=5 (UNITS: items/week)',
  ].join('\n'),
);

function accepted(options: unknown) {
  const resolved = resolveOptions(MODEL, options);
  if (!resolved.ok) throw new Error(`expected options: ${JSON.stringify(resolved.error)}`);
  return resolved.options;
}

function rejected(options: unknown, model = MODEL): RunError {
  const resolved = resolveOptions(model, options);
  if (resolved.ok) throw new Error(`expected a Run_Error for ${JSON.stringify(options)}`);
  return resolved.error;
}

describe('run settings (requirements 7.1 and 7.2)', () => {
  it('takes every setting from the SPEC Statement when the caller gives none', () => {
    for (const options of [undefined, null, {}, { dt: undefined, length: undefined, seed: undefined, overrides: undefined }]) {
      const resolved = accepted(options);
      expect(resolved.settings).toEqual({ dt: 0.25, length: 10, prtper: 2, pltper: 1 });
      expect([resolved.steps, resolved.printInterval, resolved.plotInterval]).toEqual([40, 8, 4]);
      expect(resolved.seed).toBe(0);
      expect(resolved.overrides).toEqual([]);
    }
  });

  it("uses the caller's settings, and the SPEC value for one that is undefined", () => {
    const resolved = accepted({ dt: 0.5, length: undefined, pltper: 0 });
    expect(resolved.settings).toEqual({ dt: 0.5, length: 10, prtper: 2, pltper: 0 });
    expect([resolved.steps, resolved.printInterval, resolved.plotInterval]).toEqual([20, 4, 0]);
  });

  it('rounds LENGTH / DT to a whole number of steps and keeps the LENGTH that was given', () => {
    expect(0.3 / 0.1).not.toBe(3);
    const resolved = accepted({ dt: 0.1, length: 0.3, prtper: 0, pltper: 0 });
    expect(resolved.steps).toBe(3);
    expect(resolved.settings.length).toBe(0.3);
    expect(resolved.settings.dt).toBe(0.1);
  });

  it('writes -0 for PRTPER and PLTPER as 0', () => {
    const resolved = accepted({ prtper: -0, pltper: -0 });
    expect(Object.is(resolved.settings.prtper, 0)).toBe(true);
    expect(Object.is(resolved.settings.pltper, 0)).toBe(true);
    expect(Object.is(resolved.printInterval, 0)).toBe(true);
    expect(Object.is(resolved.plotInterval, 0)).toBe(true);
  });

  it('rejects a DT or LENGTH that is not a finite Number greater than 0, naming the setting and the value', () => {
    for (const [key, label] of [['dt', 'DT'], ['length', 'LENGTH']] as const) {
      for (const value of [Number.NaN, Infinity, -Infinity, '1', 0, -0, -1, null, true, {}, [], 1n, Symbol('s'), () => 1]) {
        const error = rejected({ [key]: value });
        expect(error.code, `${label} ${String(typeof value)}`).toBe('R_SETTINGS');
        expect(error.message, `${label} ${String(typeof value)}`).toContain(`${label} is `);
      }
    }
    expect(rejected({ dt: Number.NaN }).message).toContain('DT is NaN');
    expect(rejected({ length: '1' }).message).toContain('LENGTH is "1"');
    expect(rejected({ dt: Symbol('s') }).message).toContain('a symbol');
  });

  it('rejects a PRTPER or PLTPER that is not a finite Number greater than or equal to 0, and accepts 0', () => {
    for (const [key, label] of [['prtper', 'PRTPER'], ['pltper', 'PLTPER']] as const) {
      for (const value of [Number.NaN, Infinity, -Infinity, '1', -1, -0.25, null]) {
        const error = rejected({ [key]: value });
        expect(error.code).toBe('R_SETTINGS');
        expect(error.message).toContain(`${label} is `);
      }
      expect(() => accepted({ [key]: 0 })).not.toThrow();
    }
  });

  it('rejects a LENGTH, PRTPER or PLTPER that is not a whole number of DT', () => {
    const error = rejected({ dt: 0.3 });
    expect(error.code).toBe('R_SETTINGS');
    expect(error.message).toContain('LENGTH / DT is 33.33');
    expect(error.message).toContain('PRTPER / DT is 6.66');
    expect(error.message).toContain('PLTPER / DT is 3.33');
    expect(rejected({ dt: 1, length: 10.5 }).message).toContain('LENGTH / DT is 10.5');
    expect(rejected({ dt: 1, length: 10, prtper: 0.5 }).message).toContain('PRTPER / DT is 0.5');
  });

  it('allows a ratio within 1e-9 × max(1, n) of a whole number n and rejects one beyond it', () => {
    expect(accepted({ dt: 1, length: 10 + 1e-10 }).steps).toBe(10); // 1e-10 is within 1e-9 × 10
    expect(rejected({ dt: 1, length: 10 + 1e-7 }).message).toContain('LENGTH / DT'); // 1e-7 is not
    // The tolerance grows with n: 1e-9 × 50000 = 5e-5.
    expect(accepted({ dt: 1, length: 50000 + 2e-5, prtper: 0, pltper: 0 }).steps).toBe(50000);
    expect(rejected({ dt: 1, length: 50000 + 1e-4, prtper: 0, pltper: 0 }).message).toContain('LENGTH / DT');
  });

  it('rejects an N above 100000 with N and the limit, and allows exactly 100000', () => {
    const error = rejected({ length: 100000.25, dt: 0.25 });
    expect(error.code).toBe('R_SETTINGS');
    expect(error.message).toContain('N = 400001');
    expect(error.message).toContain(String(MAX_STEPS));
    expect(accepted({ length: 25000, dt: 0.25 }).steps).toBe(MAX_STEPS);
    expect(rejected({ length: 25000.25, dt: 0.25 }).message).toContain('N = 100001');
  });

  it('names every failing setting in one Run_Error, and skips a ratio whose settings are not valid', () => {
    const error = rejected({ dt: -1, length: 'x', prtper: -2, pltper: Number.NaN });
    for (const label of ['DT', 'LENGTH', 'PRTPER', 'PLTPER']) expect(error.message).toContain(`${label} is `);
    expect(error.message).not.toContain('/ DT');

    const mixed = rejected({ dt: 0.3, pltper: -1 });
    expect(mixed.message).toContain('LENGTH / DT');
    expect(mixed.message).toContain('PRTPER / DT');
    expect(mixed.message).toContain('PLTPER is -1');
    expect(mixed.message).not.toContain('PLTPER / DT');
  });
});

describe('Seed (requirements 7.3 and 7.4)', () => {
  it('accepts an integer Number from 0 to 4294967295, and uses 0 when there is none', () => {
    for (const seed of [0, 1, 12345, MAX_SEED]) expect(accepted({ seed }).seed).toBe(seed);
    expect(accepted({}).seed).toBe(0);
    expect(accepted({ seed: undefined }).seed).toBe(0);
    expect(Object.is(accepted({ seed: -0 }).seed, 0)).toBe(true);
  });

  it('rejects any other Seed, stating the range', () => {
    for (const seed of [null, '5', 1.5, -1, MAX_SEED + 1, Number.NaN, Infinity, -Infinity, true, {}, 5n]) {
      const error = rejected({ seed });
      expect(error.code, String(typeof seed)).toBe('R_SEED');
      expect(error.message, String(typeof seed)).toContain('0 to 4294967295');
    }
    expect(rejected({ seed: '5' }).message).toContain('"5"');
    expect(rejected({ seed: null }).message).toContain('null');
    expect(rejected({ seed: 5n }).message).toContain('5n');
  });
});

describe('Override_Set (requirements 7.7 and 7.8)', () => {
  it('accepts the Names of Given_Constants with finite Numbers, in code-unit order, and writes -0 as 0', () => {
    const resolved = accepted({ overrides: { DEVS: 12, CAP: -0 } });
    expect(resolved.overrides).toEqual([{ name: 'CAP', value: 0 }, { name: 'DEVS', value: 12 }]);
    expect(Object.is(resolved.overrides[0]?.value, 0)).toBe(true);
    expect(accepted({ overrides: {} }).overrides).toEqual([]);
    expect(accepted({ overrides: { DEVS: 12, CAP: 3 } }).overrides).toEqual([{ name: 'CAP', value: 3 }, { name: 'DEVS', value: 12 }]);
  });

  it('rejects an Override_Set that is not an object', () => {
    for (const overrides of [5, null, [], ['DEVS'], 'DEVS', true]) {
      const error = rejected({ overrides });
      expect(error.code).toBe('R_OVERRIDE');
      expect(error.message).toContain('Override_Set');
    }
  });

  it('quotes every key that is not exactly a Given_Constant, in code-unit order, and lists the Given_Constants in source order', () => {
    const error = rejected({ overrides: { devs: 1, SPARE: 2, INV: 3, TB: 4, DT: 5, DEVS: 6, IN: 7, MIN: 8 } });
    expect(error.code).toBe('R_OVERRIDE');
    expect(error.message).toContain('"DT", "IN", "INV", "MIN", "SPARE", "TB", "devs"');
    expect(error.message).toContain('The Given_Constants are DEVS, CAP.');
    expect(error.message).not.toContain('"DEVS"');
    expect(rejected({ overrides: { devs: 1 } }, BARE_MODEL).message).toContain('The model has no Given_Constants.');
  });

  it('reports the keys before the values', () => {
    const error = rejected({ overrides: { devs: '12', DEVS: null } });
    expect(error.message).toContain('"devs"');
    expect(error.message).not.toContain('another value');
  });

  it('names every Given_Constant with a value that is not a finite Number, in code-unit order', () => {
    for (const value of ['12', null, Number.NaN, Infinity, -Infinity, undefined, {}, [], true, 5n]) {
      const error = rejected({ overrides: { DEVS: value } });
      expect(error.code).toBe('R_OVERRIDE');
      expect(error.message).toContain('DEVS has another value');
    }
    const both = rejected({ overrides: { DEVS: '12', CAP: null } });
    expect(both.message).toContain('CAP, DEVS have another value');
  });
});

describe('the order of the checks, and the arguments', () => {
  it('returns the first failing check: settings, then Seed, then Override_Set', () => {
    expect(rejected({ dt: Number.NaN, seed: 'x', overrides: 5 }).code).toBe('R_SETTINGS');
    expect(rejected({ seed: 'x', overrides: 5 }).code).toBe('R_SEED');
    expect(rejected({ overrides: 5 }).code).toBe('R_OVERRIDE');
  });

  it('does not change the options or the Checked_Model', () => {
    const options = { dt: 0.5, seed: 7, overrides: { DEVS: 12, CAP: -0 } }; // accepted below
    const optionsCopy = structuredClone(options);
    const modelCopy = structuredClone(MODEL);
    accepted(options);
    rejected({ overrides: { devs: 1 } });
    expect(deepEqual(options, optionsCopy)).toBe(true);
    expect(deepEqual(MODEL, modelCopy)).toBe(true);
  });
});
