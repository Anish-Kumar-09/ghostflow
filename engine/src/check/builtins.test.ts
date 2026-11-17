import { describe, expect, it } from 'vitest';
import type { BuiltInName } from '../ast.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { BASE_MODEL, checkText, summary, withLines } from '../testing/base-model.testutil.ts';
import { ARGUMENT_COUNTS } from './builtins.ts';

const LINE = BASE_MODEL.length;
const BUILTIN_CODES = new Set<string>([
  'C_ARG_COUNT',
  'C_STATEFUL_PLACEMENT',
  'C_STATEFUL_INPUT',
  'C_NOT_CONSTANT',
  'C_INITIAL_CALL',
  'C_TABLE_ARGUMENT',
  'C_TABLE_RANGE',
  'C_TABLE_LENGTH',
]);

/** Only the Diagnostics of pass 5: a probe model also triggers other passes on purpose. */
function builtinDiagnostics(text: string): readonly Diagnostic[] {
  const result = checkText(text);
  return result.ok ? [] : result.diagnostics.filter((d) => BUILTIN_CODES.has(d.code));
}

type Head = 'A' | 'R' | 'N' | 'L';

/** A model with one probe Equation whose right side is `rhs`; `column` is the column of `rhs[0]`. */
function probe(rhs: string, head: Head = 'A') {
  const prefix = { A: 'A PROBE.K=', R: 'R PROBE.KL=', N: 'N EXTRA=', L: 'L PROBE.K=' }[head];
  const text = withLines(`${prefix}${rhs} (UNITS: 1)`);
  return { text, line: LINE + 1, column: prefix.length + 1 };
}

/** `line:column:code` of the pass-5 Diagnostics of a probe, where `at` gives the offset of each in the right side. */
function expectedAt(rhs: string, head: Head, ...positions: [offset: number, code: string][]): string[] {
  const { line, column } = probe(rhs, head);
  return positions.map(([offset, code]) => `${line}:${column + offset}:${code}`);
}

const offsetOf = (rhs: string, needle: string, occurrence = 1): number => {
  let index = -1;
  for (let count = 0; count < occurrence; count += 1) index = rhs.indexOf(needle, index + 1);
  if (index === -1) throw new Error(`${needle} is not in ${rhs}`);
  return index;
};

describe('argument counts (requirement 4.7)', () => {
  const COUNTS: Record<BuiltInName, number> = {
    MIN: 2,
    MAX: 2,
    CLIP: 4,
    SWITCH: 3,
    TABLE: 5,
    TABHL: 5,
    SMOOTH: 2,
    DELAY1: 2,
    DELAY3: 2,
    STEP: 2,
    RAMP: 2,
    PULSE: 3,
    NOISE: 0,
  };

  it('uses the counts of the requirement', () => {
    expect(ARGUMENT_COUNTS).toEqual(COUNTS);
  });

  it('reports a call with any other number of arguments once, at the call, and accepts the right number', () => {
    for (const [fn, count] of Object.entries(COUNTS)) {
      for (let given = 0; given <= 6; given += 1) {
        const rhs = `${fn}(${Array.from({ length: given }, () => '1').join(',')})`;
        const found = builtinDiagnostics(probe(rhs).text).filter((d) => d.code === 'C_ARG_COUNT');
        if (given === count) {
          expect(found, rhs).toEqual([]);
        } else {
          expect(summary(found), rhs).toEqual([`${LINE + 1}:11:C_ARG_COUNT`]);
          expect(found[0]?.message, rhs).toContain(`${count} argument`);
          expect(found[0]?.message, rhs).toContain(`found ${given}`);
        }
      }
    }
  });

  it('reports a call nested in another call or in an operation at its own column', () => {
    const rhs = '1+MIN(MAX(1),2)';
    expect(summary(builtinDiagnostics(probe(rhs).text))).toEqual(expectedAt(rhs, 'A', [offsetOf(rhs, 'MAX'), 'C_ARG_COUNT']));
  });

  it('applies no other argument rule to a call with the wrong number of arguments', () => {
    expect(summary(builtinDiagnostics(probe('SMOOTH(COVER.J)').text))).toEqual([`${LINE + 1}:11:C_ARG_COUNT`]);
    expect(summary(builtinDiagnostics(probe('SMOOTH(COVER.J,COVER.K,1)').text))).toEqual([`${LINE + 1}:11:C_ARG_COUNT`]);
    expect(summary(builtinDiagnostics(probe('TABLE(1,2,3,4)').text))).toEqual([`${LINE + 1}:11:C_ARG_COUNT`]);
    expect(summary(builtinDiagnostics(probe('RAMP(COVER.K)').text))).toEqual([`${LINE + 1}:11:C_ARG_COUNT`]);
  });
});

describe('SMOOTH, DELAY1 and DELAY3 (requirement 4.8)', () => {
  it('accepts SMOOTH as the whole right side of an A Equation and DELAY1 or DELAY3 as that of an R Equation', () => {
    expect(builtinDiagnostics(probe('SMOOTH(COVER.K,LAGT)').text)).toEqual([]);
    expect(builtinDiagnostics(probe('DELAY1(IN.JK,LAGT)', 'R').text)).toEqual([]);
    expect(builtinDiagnostics(probe('DELAY3(IN.JK,LAGT)', 'R').text)).toEqual([]);
  });

  it('reports SMOOTH that is enclosed in parentheses, preceded by a sign, part of a sum or a call argument, or in another Equation', () => {
    for (const [rhs, head] of [
      ['(SMOOTH(COVER.K,LAGT))', 'A'],
      ['-SMOOTH(COVER.K,LAGT)', 'A'],
      ['1+SMOOTH(COVER.K,LAGT)', 'A'],
      ['MIN(SMOOTH(COVER.K,LAGT),1)', 'A'],
      ['SMOOTH(IN.JK,LAGT)', 'R'],
      ['SMOOTH(COVER.K,LAGT)', 'N'],
      ['2*SMOOTH(COVER.K,LAGT)', 'L'],
    ] as const) {
      expect(summary(builtinDiagnostics(probe(rhs, head).text)), `${head} ${rhs}`).toEqual(
        expectedAt(rhs, head, [offsetOf(rhs, 'SMOOTH'), 'C_STATEFUL_PLACEMENT']),
      );
    }
  });

  it('reports DELAY1 and DELAY3 that are not the whole right side of an R Equation', () => {
    for (const fn of ['DELAY1', 'DELAY3']) {
      for (const [rhs, head] of [
        [`${fn}(IN.JK,LAGT)`, 'A'],
        [`(${fn}(IN.JK,LAGT))`, 'R'],
        [`-${fn}(IN.JK,LAGT)`, 'R'],
        [`1+${fn}(IN.JK,LAGT)`, 'R'],
        [`MAX(${fn}(IN.JK,LAGT),0)`, 'R'],
        [`${fn}(IN.JK,LAGT)`, 'N'],
      ] as const) {
        const placement = builtinDiagnostics(probe(rhs, head).text).filter((d) => d.code === 'C_STATEFUL_PLACEMENT');
        expect(summary(placement), `${head} ${rhs}`).toEqual(expectedAt(rhs, head, [offsetOf(rhs, fn), 'C_STATEFUL_PLACEMENT']));
      }
    }
  });

  it('accepts a Level or Auxiliary with .K, or a Rate with .JK, as the input of SMOOTH', () => {
    for (const input of ['COVER.K', 'INV.K', 'IN.JK']) {
      expect(builtinDiagnostics(probe(`SMOOTH(${input},LAGT)`).text), input).toEqual([]);
    }
  });

  it('reports an input of SMOOTH that is anything else, at the argument', () => {
    for (const input of ['COVER.J', 'IN.K', 'INV.JK', 'COVER.JK', '(COVER.K)', '-COVER.K', '+IN.JK', 'COVER.K+1', 'RATE', 'TB', '1', 'DT', 'TIME.K', 'MIN(1,2)']) {
      const rhs = `SMOOTH(${input},LAGT)`;
      const found = builtinDiagnostics(probe(rhs).text).filter((d) => d.code === 'C_STATEFUL_INPUT');
      expect(summary(found), input).toEqual(expectedAt(rhs, 'A', [offsetOf(rhs, '(') + 1, 'C_STATEFUL_INPUT']));
    }
  });

  it('accepts only a Rate with .JK as the input of DELAY1 and DELAY3, and reports anything else at the argument', () => {
    for (const fn of ['DELAY1', 'DELAY3']) {
      expect(builtinDiagnostics(probe(`${fn}(IN.JK,LAGT)`, 'R').text)).toEqual([]);
      for (const input of ['IN.K', 'IN.KL', 'IN', 'COVER.JK', 'COVER.K', 'INV.JK', '(IN.JK)', '-IN.JK', 'IN.JK*2', '1']) {
        const rhs = `${fn}(${input},LAGT)`;
        const found = builtinDiagnostics(probe(rhs, 'R').text).filter((d) => d.code === 'C_STATEFUL_INPUT');
        expect(summary(found), `${fn} ${input}`).toEqual(expectedAt(rhs, 'R', [offsetOf(rhs, '(') + 1, 'C_STATEFUL_INPUT']));
      }
    }
  });

  it('leaves a Name that no Equation defines to C_UNDEFINED', () => {
    expect(builtinDiagnostics(probe('SMOOTH(MISSING.K,LAGT)').text)).toEqual([]);
    expect(builtinDiagnostics(probe('DELAY3(MISSING.JK,LAGT)', 'R').text)).toEqual([]);
    expect(builtinDiagnostics(probe('SMOOTH(MISSING.J,LAGT)').text).map((d) => d.code)).toEqual(['C_STATEFUL_INPUT']);
  });

  it('states what was expected', () => {
    const placement = builtinDiagnostics(probe('1+SMOOTH(COVER.K,LAGT)').text)[0];
    expect(placement?.message).toContain('entire right side of an A Equation');
    const input = builtinDiagnostics(probe('DELAY1(IN.K,LAGT)', 'R').text)[0];
    expect(input?.message).toContain('a Rate with .JK');
  });
});

describe('Constant_Expression arguments and N Equations (requirement 4.9)', () => {
  it('accepts literals, Given_Constants, Computed_Constants, DT, signs, + - * / and parentheses', () => {
    for (const time of ['5', '.5', 'LAGT', 'STOCK0', 'DT', 'LAGT*2', '(LAGT+DT)/2', '-5', '+5', 'LAGT-STOCK0*DT', '((3))']) {
      for (const rhs of [`STEP(10,${time})`, `SMOOTH(COVER.K,${time})`, `RAMP(${time},${time})`, `PULSE(5,${time},${time})`]) {
        expect(builtinDiagnostics(probe(rhs).text).filter((d) => d.code === 'C_NOT_CONSTANT'), rhs).toEqual([]);
      }
      expect(builtinDiagnostics(probe(`DELAY3(IN.JK,${time})`, 'R').text).filter((d) => d.code === 'C_NOT_CONSTANT')).toEqual([]);
    }
  });

  it('reports a time argument, slope or interval that is not a Constant_Expression, at the argument', () => {
    const cases: [rhs: string, bad: string[]][] = [
      ['STEP(10,TIME.K)', ['TIME.K']],
      ['STEP(10,COVER.K)', ['COVER.K']],
      ['STEP(10,LAGT*IN.JK)', ['LAGT*IN.JK']],
      ['STEP(10,MIN(1,2))', ['MIN(1,2)']],
      ['STEP(10,TB)', ['TB']],
      ['STEP(10,INV.J)', ['INV.J']],
      ['RAMP(COVER.K,5)', ['COVER.K']],
      ['RAMP(COVER.K,TIME.K)', ['COVER.K', 'TIME.K']],
      ['PULSE(10,COVER.K,2)', ['COVER.K']],
      ['PULSE(10,2,IN.JK)', ['IN.JK']],
      ['PULSE(10,COVER.K,IN.JK)', ['COVER.K', 'IN.JK']],
      ['SMOOTH(COVER.K,INV.K)', ['INV.K']],
      ['STEP(10,NOISE())', ['NOISE()']],
    ];
    for (const [rhs, bad] of cases) {
      const found = builtinDiagnostics(probe(rhs).text).filter((d) => d.code === 'C_NOT_CONSTANT');
      expect(summary(found), rhs).toEqual(
        bad.map((argument) => `${LINE + 1}:${probe(rhs).column + offsetOf(rhs, argument)}:C_NOT_CONSTANT`),
      );
    }
    const delay = builtinDiagnostics(probe('DELAY3(IN.JK,TIME.K)', 'R').text).filter((d) => d.code === 'C_NOT_CONSTANT');
    expect(summary(delay)).toEqual([`${LINE + 1}:${probe('x', 'R').column + 'DELAY3(IN.JK,'.length}:C_NOT_CONSTANT`]);
  });

  it('puts no condition on the height of STEP or PULSE', () => {
    expect(builtinDiagnostics(probe('STEP(COVER.K*IN.JK,5)').text)).toEqual([]);
    expect(builtinDiagnostics(probe('PULSE(MIN(COVER.K,1),2,3)').text)).toEqual([]);
  });

  it('reports a call of STEP, RAMP, PULSE or NOISE in an N Equation, at the call', () => {
    for (const rhs of ['STEP(1,2)', 'RAMP(1,2)', 'PULSE(1,2,3)', 'NOISE()', '1+NOISE()', '2*(STEP(1,2))']) {
      const fn = /STEP|RAMP|PULSE|NOISE/.exec(rhs)?.[0] ?? '';
      const found = builtinDiagnostics(probe(rhs, 'N').text).filter((d) => d.code === 'C_INITIAL_CALL');
      expect(summary(found), rhs).toEqual(expectedAt(rhs, 'N', [offsetOf(rhs, fn), 'C_INITIAL_CALL']));
      expect(found[0]?.message).toContain(fn);
    }
    const other = builtinDiagnostics(withLines('N OTHER=STEP(1,2) (UNITS: 1)')).map((d) => d.code);
    expect(other).toEqual(['C_INITIAL_CALL']);
  });

  it('allows these calls in the other types of Equation', () => {
    for (const head of ['A', 'R', 'L'] as const) {
      expect(builtinDiagnostics(probe('STEP(1,2)+RAMP(1,2)+PULSE(1,2,3)+NOISE()', head).text).filter((d) => d.code === 'C_INITIAL_CALL')).toEqual([]);
    }
  });
});

describe('TABLE and TABHL (requirement 4.10)', () => {
  const fns = ['TABLE', 'TABHL'] as const;

  it('accepts a Table whose entry count is (HIGH - LOW) / INC + 1', () => {
    const extra = ['T T5=0/1/2/3/4 (UNITS: 1)', 'T T4=0/1/2/3 (UNITS: 1)'];
    for (const fn of fns) {
      for (const [args, table] of [
        ['TB,COVER.K,0,2,1', 'TB'],
        ['TB,COVER.K,-1,1,1', 'TB'],
        ['TB,COVER.K,+0,+2,+1', 'TB'],
        ['TB,COVER.K,0,100,50', 'TB'],
        ['T5,COVER.K,0,1,.25', 'T5'],
        ['T4,COVER.K,0,0.3,0.1', 'T4'],
        ['T4,COVER.K,0,3,1', 'T4'],
        ['TB,COVER.K,-2,-0,1', 'TB'],
      ] as const) {
        const text = withLines(...extra, `A PROBE.K=${fn}(${args}) (UNITS: 1)`);
        expect(builtinDiagnostics(text), `${fn}(${args}) with ${table}`).toEqual([]);
      }
    }
  });

  it('reports a first argument that is not the Name of a Table, written without Time_Subscript, parentheses or sign', () => {
    for (const fn of fns) {
      for (const first of ['(TB)', '-TB', '+TB', 'TB.K', 'COVER.K', 'RATE', 'MISSING', '1', 'MIN(1,2)']) {
        const rhs = `${fn}(${first},COVER.K,0,2,1)`;
        const found = builtinDiagnostics(probe(rhs).text);
        expect(summary(found), rhs).toEqual(expectedAt(rhs, 'A', [offsetOf(rhs, '(') + 1, 'C_TABLE_ARGUMENT']));
        expect(found[0]?.message).toContain('Name of a Table');
      }
    }
  });

  it('reports each of LOW, HIGH and INC that is not a Signed_Literal, and nothing more for the call', () => {
    for (const fn of ['TABLE', 'TABHL']) {
      const rhs = `${fn}(TB,COVER.K,RATE,(2),1+0)`;
      const found = builtinDiagnostics(probe(rhs).text);
      expect(summary(found)).toEqual(
        expectedAt(rhs, 'A', [offsetOf(rhs, 'RATE'), 'C_TABLE_ARGUMENT'], [offsetOf(rhs, '(2)'), 'C_TABLE_ARGUMENT'], [offsetOf(rhs, '1+0'), 'C_TABLE_ARGUMENT']),
      );
      expect(found.map((d) => d.message.match(/the (\w+) argument/)?.[1])).toEqual(['LOW', 'HIGH', 'INC']);
    }
    const lowOnly = 'TABLE(TB,COVER.K,0*1,2,1)';
    expect(summary(builtinDiagnostics(probe(lowOnly).text))).toEqual(expectedAt(lowOnly, 'A', [offsetOf(lowOnly, '0*1'), 'C_TABLE_ARGUMENT']));
    const signed = 'TABLE(TB,COVER.K,--1,2,1)';
    expect(builtinDiagnostics(probe(signed).text).map((d) => d.code)).toEqual(['C_TABLE_ARGUMENT']);
  });

  it('reports a first argument and a limit that are both wrong, without a range or length check', () => {
    const rhs = 'TABLE(COVER.K,COVER.K,0,2,0)';
    expect(builtinDiagnostics(probe(rhs).text).map((d) => d.code)).toEqual(['C_TABLE_ARGUMENT']);
  });

  it('reports INC not greater than 0, HIGH not greater than LOW, or a range that is not a whole multiple of INC, once at the call', () => {
    for (const range of ['0,2,0', '0,2,-1', '2,0,1', '1,1,1', '0,2,0.7', '0,2,3', '0,1E308,1E-308', '-1E308,1E308,1']) {
      const rhs = `TABLE(TB,COVER.K,${range})`;
      const found = builtinDiagnostics(probe(rhs).text);
      expect(summary(found), range).toEqual([`${LINE + 1}:11:C_TABLE_RANGE`]);
      expect(found[0]?.message, range).toContain('INC greater than 0');
      expect(found[0]?.message, range).toContain('whole multiple of INC');
    }
  });

  it('reports a Table whose number of entries is not (HIGH - LOW) / INC + 1, stating the expected and actual numbers', () => {
    for (const fn of fns) {
      const rhs = `${fn}(TB,COVER.K,0,4,1)`;
      const found = builtinDiagnostics(probe(rhs).text);
      expect(summary(found)).toEqual([`${LINE + 1}:11:C_TABLE_LENGTH`]);
      expect(found[0]?.message).toContain('Expected 5 entries');
      expect(found[0]?.message).toContain('it has 3');
      expect(found[0]?.message).toContain("'TB'");
    }
    expect(builtinDiagnostics(probe('TABLE(TB,COVER.K,0,1,1)').text).map((d) => d.message)[0]).toContain('Expected 2 entries');
    expect(builtinDiagnostics(probe('TABLE(TB,COVER.K,0,0.3,0.1)').text).map((d) => d.message)[0]).toContain('Expected 4 entries');
  });

  it('checks a nested call at its own position', () => {
    const rhs = '1+MAX(2,TABLE(TB,COVER.K,0,4,1))';
    expect(summary(builtinDiagnostics(probe(rhs).text))).toEqual(expectedAt(rhs, 'A', [offsetOf(rhs, 'TABLE'), 'C_TABLE_LENGTH']));
  });
});

describe('pass 5 in the whole check', () => {
  it('skips an Equation that criterion 4.1 reports', () => {
    expect(summary(builtinDiagnostics(withLines('R IN.KL=STEP(1) (UNITS: items/week)')))).toEqual([]);
    expect(summary(builtinDiagnostics(withLines('N COVER=NOISE() (UNITS: 1)')))).toEqual([]);
  });

  it('is reported with the other passes, sorted by line and column', () => {
    const text = withLines('A PROBE.K=MIN(1)+TABLE(TB,COVER.K,0,4,1)+FOO.K (UNITS: 1)');
    const result = checkText(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // The right side starts in column 11: MIN(1) there, TABLE( after `MIN(1)+`, FOO after the 23-character call and `+`.
    expect(summary(result.diagnostics)).toEqual([
      `${LINE + 1}:11:C_ARG_COUNT`,
      `${LINE + 1}:18:C_TABLE_LENGTH`,
      `${LINE + 1}:42:C_UNDEFINED`,
    ]);
  });
});
