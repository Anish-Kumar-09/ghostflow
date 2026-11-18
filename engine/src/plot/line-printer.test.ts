import { describe, expect, it } from 'vitest';
import { run } from '../run/run.ts';
import type { PlotGroupData, RunResult } from '../run/types.ts';
import { modelOf } from '../testing/base-model.testutil.ts';
import { deepEqual } from '../testing/deep-equal.testutil.ts';
import { linePrint } from './line-printer.ts';

/**
 * 25 plot rows (N = 24, PLTPER = DT). STOCK is 10 + k, HALF is STOCK / 2 and IN is 2. The first
 * PLOT Statement has the Scale_Groups STOCK (0,50) and HALF, IN (auto-scaled to 0 and 20).
 */
const MODEL_LINES = [
  'SPEC DT=0.5/LENGTH=12/PRTPER=0/PLTPER=0.5 (UNITS: week)',
  'C RATE=2 (UNITS: items/week)',
  'L STOCK.K=STOCK.J+(DT)(IN.JK) (UNITS: items)',
  'N STOCK=10 (UNITS: items)',
  'R IN.KL=RATE (UNITS: items/week)',
  'A HALF.K=STOCK.K/2 (UNITS: items)',
  'PLOT STOCK=S(0,50)/HALF=H,IN=N',
  'PLOT IN=I(0,4)',
];

function succeeded(lines: readonly string[]): RunResult {
  const outcome = run(modelOf(lines.join('\n')));
  if (!outcome.ok) throw new Error(`expected a Run_Result: ${JSON.stringify(outcome.error)}`);
  return outcome.result;
}

const RESULT = succeeded(['*LINE PRINTER TEST', ...MODEL_LINES]);

/** The text split into lines, after the checks that hold for every output: `\n` ends each line, at most 132 characters, no blank at the end. */
function linesOf(text: string): string[] {
  expect(text.endsWith('\n'), 'ends with a line end').toBe(true);
  expect(text.includes('\r')).toBe(false);
  const lines = text.slice(0, -1).split('\n');
  for (const line of lines) {
    expect(line.length, `the length of ${JSON.stringify(line)}`).toBeLessThanOrEqual(132);
    expect(/[ \t]$/.test(line), `${JSON.stringify(line)} ends in a blank`).toBe(false);
  }
  return lines;
}

const SCALE_ENDS = [11, 36, 61, 86, 111];

/** A scale line built by placing each text so that it ends in its column. */
function expectedScaleLine(texts: readonly string[], symbols: string): string {
  let line = '';
  texts.forEach((text, i) => {
    line = line.padEnd((SCALE_ENDS[i] ?? 0) - text.length) + text;
  });
  return `${line} ${symbols}`;
}

/** A row built from the rules of requirements 11.3 to 11.5: `marks` maps a position to its symbol. */
function expectedRow(label: string | null, marks: Readonly<Record<number, string>>, notes = ''): string {
  let field = '';
  for (let position = 0; position <= 100; position += 1) {
    field += marks[position] ?? (label !== null ? '-' : [0, 25, 50, 75, 100].includes(position) ? '.' : ' ');
  }
  const margin = label !== null ? `${label.padStart(9)} ` : ' '.repeat(10);
  return margin + field + (notes === '' ? '' : ` ${notes}`);
}

const RUN_ID = 'a1b2c3d4'.repeat(8);

interface Series {
  readonly name: string;
  readonly symbol: string;
  readonly values: readonly number[];
}

function series(name: string, symbol: string, ...values: number[]): Series {
  return { name, symbol, values };
}

/** A Scale_Group as the plot data records it, with the five scale values of requirement 10.8. */
function group(low: number, high: number, ...entries: Series[]): PlotGroupData {
  const scale = [low, low + (high - low) / 4, low + 2 * (high - low) / 4, low + 3 * (high - low) / 4, high] as const;
  return { low, high, scale, series: entries };
}

/** A Run_Result whose only PLOT Statement is made of the groups, with one row for each of the times. */
function resultOf(times: readonly number[], groups: readonly PlotGroupData[], title = 'HAND MADE'): RunResult {
  return { ...RESULT, title, runId: RUN_ID, plot: { times, plots: [{ groups }] } };
}

/** The text of a result with one row, without the header: the row itself. */
function onlyRow(result: RunResult): string {
  const lines = linesOf(linePrint(result, 0));
  const last = lines.at(-1);
  if (last === undefined) throw new Error('no lines');
  return last;
}

describe('linePrint on a run (requirements 11.1 to 11.5)', () => {
  it('writes the title line, the legend, a scale line for each Scale_Group and a row for each Plot_Step, in that order', () => {
    const lines = linesOf(linePrint(RESULT, 0));
    expect(lines).toHaveLength(1 + 1 + 2 + 25);
    expect(lines[0]).toBe(`LINE PRINTER TEST ${RESULT.runId}`);
    expect(lines[1]).toBe('STOCK=S,HALF=H,IN=N');
    expect(lines[2]).toBe(expectedScaleLine(['0', '12.5', '25', '37.5', '50'], 'S'));
    expect(lines[3]).toBe(expectedScaleLine(['0', '5', '10', '15', '20'], 'HN'));
    expect(RESULT.plot.plots[0]?.groups.map((g) => [g.low, g.high])).toEqual([[0, 50], [0, 20]]); // the premise: the auto-scale
  });

  it('writes the rows with the positions of the values, TIME labels every tenth row and grid marks in the others', () => {
    const rows = linesOf(linePrint(RESULT, 0)).slice(4);
    // STOCK is at position 20 + 2k, HALF at 25 + 2.5k (a half rounds up) and IN at 10.
    expect(rows[0]).toBe(expectedRow('0', { 20: 'S', 25: 'H', 10: 'N' }));
    expect(rows[1]).toBe(expectedRow(null, { 22: 'S', 28: 'H', 10: 'N' })); // HALF is at 27.5
    expect(rows[5]).toBe(expectedRow(null, { 30: 'S', 38: 'H', 10: 'N' })); // HALF is at 37.5
    expect(rows[10]).toBe(expectedRow('5', { 40: 'S', 50: 'H', 10: 'N' })); // TIME 5
    expect(rows[15]).toBe(expectedRow(null, { 50: 'S', 63: 'H', 10: 'N' })); // a symbol on a grid position hides the mark
    expect(rows[20]).toBe(expectedRow('10', { 60: 'S', 75: 'H', 10: 'N' }));
    expect(rows[24]).toBe(expectedRow(null, { 68: 'S', 85: 'H', 10: 'N' }));
    expect(rows).toHaveLength(25);
  });

  it('writes the plot of each PLOT Statement by its index', () => {
    const lines = linesOf(linePrint(RESULT, 1));
    expect(lines.slice(0, 3)).toEqual([`LINE PRINTER TEST ${RESULT.runId}`, 'IN=I', expectedScaleLine(['0', '1', '2', '3', '4'], 'I')]);
    expect(lines).toHaveLength(3 + 25);
    expect(lines[3]).toBe(expectedRow('0', { 50: 'I' }));
    expect(lines[4]).toBe(expectedRow(null, { 50: 'I' }));
  });

  it('gives the empty text for every index when PLTPER is 0', () => {
    const quiet = succeeded(['*QUIET', ...MODEL_LINES.map((line) => line.replace('PLTPER=0.5', 'PLTPER=0'))]);
    expect(quiet.settings.pltper).toBe(0);
    for (const index of [0, 1, 2, -1, 7, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(linePrint(quiet, index), String(index)).toBe('');
    const withoutPlots = succeeded(['*NO PLOTS', ...MODEL_LINES.slice(0, 6).map((line) => line.replace('PLTPER=0.5', 'PLTPER=0'))]);
    expect(linePrint(withoutPlots, 0)).toBe('');
  });

  it('throws a RangeError for an index that is not the index of a PLOT Statement when PLTPER is above 0', () => {
    for (const index of [2, 3, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1e21]) {
      expect(() => linePrint(RESULT, index), String(index)).toThrow(RangeError);
    }
    expect(() => linePrint(RESULT, 2)).toThrow(/an integer from 0 to 1, but found 2/);
    const withoutPlots = succeeded(['*NO PLOTS', ...MODEL_LINES.slice(0, 6)]);
    expect(() => linePrint(withoutPlots, 0)).toThrow(/has none/);
  });

  it('starts with the Run_ID alone when the model has no title', () => {
    const untitled = succeeded(MODEL_LINES);
    expect(untitled.title).toBe('');
    expect(linesOf(linePrint(untitled, 0))[0]).toBe(untitled.runId);
  });

  it('leaves the Run_Result unchanged and gives the same text again', () => {
    const before = structuredClone(RESULT);
    const first = [linePrint(RESULT, 0), linePrint(RESULT, 1)];
    expect(deepEqual(RESULT, before)).toBe(true);
    expect([linePrint(RESULT, 0), linePrint(RESULT, 1)]).toEqual(first);
  });
});

describe('linePrint on plot data (requirements 11.1 to 11.5)', () => {
  it('cuts the title to its first 67 characters, so that the title line has 132 characters at most', () => {
    const long = 'T'.repeat(80);
    const lines = linesOf(linePrint(resultOf([0], [group(0, 100, series('A', 'S', 50))], long), 0));
    expect(lines[0]).toBe(`${'T'.repeat(67)} ${RUN_ID}`);
    expect(lines[0]?.length).toBe(132);
    expect(linesOf(linePrint(resultOf([0], [group(0, 100, series('A', 'S', 50))], 'U'.repeat(67)), 0))[0]).toBe(`${'U'.repeat(67)} ${RUN_ID}`);
    expect(linesOf(linePrint(resultOf([0], [group(0, 100, series('A', 'S', 50))], ''), 0))[0]).toBe(RUN_ID);
  });

  it('breaks a legend of more than 132 characters directly after the last comma within the first 132', () => {
    // Ten entries of 22 characters: the commas are at 22, 45, 68, 91, 114 and 137 (0-based), so the first line ends with the one at 114.
    const names = Array.from({ length: 10 }, (_, i) => `${String.fromCharCode(65 + i)}${'N'.repeat(19)}`);
    const entries = names.map((name, i) => series(name, String(i), 50));
    const lines = linesOf(linePrint(resultOf([0], [group(0, 100, ...entries)]), 0));
    const legend = names.map((name, i) => `${name}=${i}`);
    expect(lines.slice(1, 3)).toEqual([`${legend.slice(0, 5).join(',')},`, legend.slice(5).join(',')]);
    expect(lines).toHaveLength(1 + 2 + 1 + 1);
  });

  it('breaks a legend after the 132nd character when the first 132 hold no comma, and keeps a legend of 132 characters whole', () => {
    const long = series('A'.repeat(139), 'S', 50); // `AAAA…=S` has 141 characters
    const lines = linesOf(linePrint(resultOf([0], [group(0, 100, long)]), 0));
    expect(lines.slice(1, 3)).toEqual(['A'.repeat(132), `${'A'.repeat(7)}=S`]);
    const exact = series('B'.repeat(130), 'S', 50); // 132 characters
    expect(linesOf(linePrint(resultOf([0], [group(0, 100, exact)]), 0))[1]).toBe(`${'B'.repeat(130)}=S`);
    const next = series('C'.repeat(131), 'S', 50); // 133 characters, no comma: the 132nd is the `=`
    expect(linesOf(linePrint(resultOf([0], [group(0, 100, next)]), 0)).slice(1, 3)).toEqual([`${'C'.repeat(131)}=`, 'S']);
  });

  it('ends each scale value in the column of position 0, 25, 50, 75 and 100, then one blank and the symbols', () => {
    const lines = linesOf(linePrint(resultOf([0], [group(0, 100, series('A', 'S', 50)), group(-123456789, 987654321, series('B', 'T', 0), series('C', '*', 1))]), 0));
    expect(lines[2]).toBe(expectedScaleLine(['0', '25', '50', '75', '100'], 'S'));
    // -123456789 and 987654321 are the limits; the values between are 154320988.5, 432098766 and 709876543.5.
    expect(lines[3]).toBe(expectedScaleLine(['-123.46M', '154.32M', '432.1M', '709.88M', '987.65M'], 'T*'));
    for (const line of [lines[2], lines[3]]) expect(line?.slice(111, 112), 'column 112').toBe(' ');
    expect(lines[3]?.length).toBe(111 + 1 + 2);
    expect(lines[2]?.slice(8, 11)).toBe('  0'); // ends in column 11
    expect(lines[2]?.slice(34, 36)).toBe('25'); // ends in column 36
    expect(lines[2]?.slice(108, 111)).toBe('100'); // ends in column 111
  });

  it('puts a value at position round(100 × (v - LOW) / (HIGH - LOW)), for LOW, HIGH, the middle and halves', () => {
    const position = (low: number, high: number, value: number): number => {
      const row = onlyRow(resultOf([0], [group(low, high, series('A', 'X', value))]));
      return row.slice(10).indexOf('X');
    };
    expect(position(0, 100, 0)).toBe(0);
    expect(position(0, 100, 100)).toBe(100);
    expect(position(0, 100, 50)).toBe(50);
    expect(position(-5, 5, 0)).toBe(50);
    expect([1, 3, 5, 197, 199].map((value) => position(0, 200, value))).toEqual([1, 2, 3, 99, 100]); // 0.5, 1.5, 2.5, 98.5 and 99.5 round up
    expect(position(0, 200, 0.99)).toBe(0);
    for (const [low, high] of [[0, 100], [-50, 50], [0.1, 0.7], [-3.3, 9.9], [1e6, 1e6 + 37], [0, 3]] as const) {
      for (let step = 0; step <= 60; step += 1) {
        const value = Math.min(high, Math.max(low, low + ((high - low) * step) / 60)); // rounding must not take it off the scale
        expect(position(low, high, value), `${value} in (${low},${high})`).toBe(Math.round((100 * (value - low)) / (high - low)));
      }
    }
  });

  it('writes the symbol of the first Variable at a shared position and one superposition note, whatever the Scale_Groups', () => {
    const row = onlyRow(resultOf([0], [group(0, 100, series('A', 'A', 50), series('B', 'B', 50)), group(0, 10, series('C', 'C', 5))]));
    expect(row).toBe(expectedRow('0', { 50: 'A' }, 'ABC'));
    expect(row.slice(111, 113)).toBe(' A'); // column 112 is blank, and the notes start in column 113
  });

  it('writes the superposition notes in increasing order of position, with the symbols in PLOT order', () => {
    const row = onlyRow(resultOf([0], [group(0, 100, series('F', 'F', 80), series('D', 'D', 20), series('G', 'G', 80), series('E', 'E', 20))]));
    expect(row).toBe(expectedRow('0', { 80: 'F', 20: 'D' }, 'DE,FG'));
  });

  it('writes no symbol for a value below LOW or above HIGH, only a note, and counts LOW and HIGH themselves as on the scale', () => {
    expect(onlyRow(resultOf([0], [group(0, 100, series('A', 'A', -1), series('B', 'B', 101), series('C', 'C', 50))]))).toBe(
      expectedRow('0', { 50: 'C' }, 'A<B>'),
    );
    expect(onlyRow(resultOf([0], [group(0, 100, series('L', 'L', 0), series('H', 'H', 100))]))).toBe(expectedRow('0', { 0: 'L', 100: 'H' }));
    expect(onlyRow(resultOf([0], [group(0, 100, series('L', 'L', -1e-9), series('H', 'H', 100.0000001))]))).toBe(expectedRow('0', {}, 'L<H>'));
  });

  it('follows the superposition notes with one comma and the off-scale notes, which have no separator', () => {
    const row = onlyRow(
      resultOf([0], [group(0, 100, series('A', 'A', 30), series('B', 'B', 30), series('C', 'C', -5), series('D', 'D', 500), series('E', 'E', 70), series('F', 'F', 70))]),
    );
    expect(row).toBe(expectedRow('0', { 30: 'A', 70: 'E' }, 'AB,EF,C<D>'));
  });

  it('keeps a row of ten Variables within 132 characters: all off scale, and all at one position', () => {
    const symbols = 'ABCDEFGHIJ'.split('');
    const above = onlyRow(resultOf([0], [group(0, 100, ...symbols.map((symbol) => series(symbol, symbol, 500)))]));
    expect(above).toBe(expectedRow('0', {}, 'A>B>C>D>E>F>G>H>I>J>'));
    expect(above.length).toBe(132);
    const together = onlyRow(resultOf([0], [group(0, 100, ...symbols.map((symbol) => series(symbol, symbol, 50)))]));
    expect(together).toBe(expectedRow('0', { 50: 'A' }, 'ABCDEFGHIJ'));
  });

  it('writes a TIME label in every tenth row, right-aligned to end in column 9, and `-` or grid marks elsewhere', () => {
    const times = Array.from({ length: 21 }, (_, i) => i * 1000);
    const values = times.map((time) => time / 200); // positions 0, 5, 10, ...
    const lines = linesOf(linePrint(resultOf(times, [group(0, 100, { name: 'A', symbol: 'A', values })]), 0));
    const rows = lines.slice(3);
    expect(rows).toHaveLength(21);
    rows.forEach((row, i) => {
      const marks = { [Math.round(i * 5)]: 'A' };
      const expected = i % 10 === 0 ? expectedRow(['0', '10T', '20T'][i / 10] ?? '', marks) : expectedRow(null, marks);
      expect(row, `row ${i}`).toBe(expected);
    });
    expect(rows[10]?.slice(0, 10)).toBe('      10T '); // columns 1 to 9 end with the label, and column 10 is blank
    expect(rows[1]?.slice(0, 10)).toBe(' '.repeat(10));
  });

  it('shows a symbol at a grid position or at position 0 and 100 instead of the mark', () => {
    const row = onlyRow(resultOf([0, 1], [group(0, 100, series('A', 'A', 0, 25), series('B', 'B', 100, 75))]));
    expect(row).toBe(expectedRow(null, { 25: 'A', 75: 'B' })); // the last row is row 1, which has grid marks
    const first = linesOf(linePrint(resultOf([0, 1], [group(0, 100, series('A', 'A', 0, 25), series('B', 'B', 100, 75))]), 0))[3];
    expect(first).toBe(expectedRow('0', { 0: 'A', 100: 'B' }));
  });
});
