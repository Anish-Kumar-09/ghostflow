import type { PlotGroupData, RunResult } from '../run/types.ts';
import { plotNumber } from './plot-number.ts';

/**
 * The Line_Printer (requirements 11.1 to 11.5): one PLOT Statement of a Run_Result as text for a
 * 132-column line printer. Every number that it shows is in the plot data of the Run_Result, and
 * the only arithmetic is the choice of a plot position from a value and the limits that the plot
 * data records for the value's Scale_Group.
 *
 * Columns count from 1. Columns 1 to 9 hold the TIME label of every tenth row (right-aligned),
 * column 10 is blank, columns 11 to 111 hold the plot positions 0 to 100, and, in a row that
 * has notes, column 112 is blank and the notes start in column 113.
 */

const LINE_WIDTH = 132;
const TITLE_WIDTH = 67;
const LAST_POSITION = 100;
const MARGIN_WIDTH = 10;
const LABEL_WIDTH = 9;
const LABEL_EVERY = 10;
/** The columns in which the five scale values end: those of the positions 0, 25, 50, 75 and 100. */
const SCALE_END_COLUMNS: readonly number[] = [11, 36, 61, 86, 111];
const GRID_POSITIONS: ReadonlySet<number> = new Set([0, 25, 50, 75, 100]);

/** One plotted Variable of the PLOT Statement, with the limits of its Scale_Group. */
interface Plotted {
  readonly symbol: string;
  readonly values: readonly number[];
  readonly low: number;
  readonly high: number;
}

/** The legend: the `NAME=SYMBOL` entries separated by commas, broken after the last comma within 132 characters, or after the 132nd character. */
function legendLines(entries: readonly string[]): string[] {
  const lines: string[] = [];
  let rest = entries.join(',');
  while (rest.length > LINE_WIDTH) {
    const comma = rest.slice(0, LINE_WIDTH).lastIndexOf(',');
    const cut = comma >= 0 ? comma + 1 : LINE_WIDTH;
    lines.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  lines.push(rest);
  return lines;
}

/** The scale line of a Scale_Group: its five scale values ending in the columns of positions 0, 25, 50, 75 and 100, one blank and the symbols. */
function scaleLine(group: PlotGroupData): string {
  let line = '';
  group.scale.forEach((value, i) => {
    const end = SCALE_END_COLUMNS[i] ?? 0;
    line += plotNumber(value).padStart(end - line.length);
  });
  return `${line} ${group.series.map((entry) => entry.symbol).join('')}`;
}

function valueAt(values: readonly number[], row: number): number {
  const value = values[row];
  if (value === undefined) throw new Error(`The plot data has no value at row ${row}.`);
  return value;
}

/** One row of the plot: the margin, the 101 plot positions and the notes. */
function rowLine(row: number, time: number, plotted: readonly Plotted[]): string {
  const occupants = new Map<number, string[]>(); // plot position -> the symbols there, in PLOT order
  const offScale: string[] = [];
  for (const { symbol, values, low, high } of plotted) {
    const value = valueAt(values, row);
    if (value < low) {
      offScale.push(`${symbol}<`);
    } else if (value > high) {
      offScale.push(`${symbol}>`);
    } else {
      const position = Math.round((100 * (value - low)) / (high - low)); // the multiplication first, halves rounded up
      const symbols = occupants.get(position);
      if (symbols === undefined) occupants.set(position, [symbol]);
      else symbols.push(symbol);
    }
  }

  const labelled = row % LABEL_EVERY === 0;
  const field: string[] = Array.from({ length: LAST_POSITION + 1 }, (_, position) => (labelled ? '-' : GRID_POSITIONS.has(position) ? '.' : ' '));
  for (const [position, symbols] of occupants) {
    const [first] = symbols;
    if (first !== undefined) field[position] = first;
  }

  const shared = [...occupants]
    .filter(([, symbols]) => symbols.length > 1)
    .sort(([a], [b]) => a - b)
    .map(([, symbols]) => symbols.join(''));
  const notes = shared.join(',') + (shared.length > 0 && offScale.length > 0 ? ',' : '') + offScale.join('');

  const margin = labelled ? `${plotNumber(time).padStart(LABEL_WIDTH)} ` : ' '.repeat(MARGIN_WIDTH);
  return margin + field.join('') + (notes === '' ? '' : ` ${notes}`);
}

/**
 * The plot of one PLOT Statement of a Run_Result, identified by its index among the PLOT
 * Statements in source order, counting from 0: the title line, the legend, one scale line for
 * each Scale_Group and one row for each Plot_Step, every line ended by `\n`. The text is empty
 * when the effective PLTPER is 0, whatever the index. Otherwise an index that is not the index
 * of a PLOT Statement is a RangeError.
 */
export function linePrint(result: RunResult, index: number): string {
  if (result.settings.pltper === 0) return '';
  const { plots, times } = result.plot;
  const plot = Number.isInteger(index) ? plots[index] : undefined;
  if (plot === undefined) {
    const found = String(index);
    throw new RangeError(
      plots.length === 0
        ? `Expected the index of a PLOT Statement, but the Run_Result has none, and found ${found}.`
        : `Expected the index of a PLOT Statement, an integer from 0 to ${plots.length - 1}, but found ${found}.`,
    );
  }

  const series = plot.groups.flatMap((group) => group.series.map((entry) => ({ entry, group })));
  const lines = [
    result.title === '' ? result.runId : `${result.title.slice(0, TITLE_WIDTH)} ${result.runId}`,
    ...legendLines(series.map(({ entry }) => `${entry.name}=${entry.symbol}`)),
    ...plot.groups.map(scaleLine),
  ];
  const plotted: Plotted[] = series.map(({ entry, group }) => ({ symbol: entry.symbol, values: entry.values, low: group.low, high: group.high }));
  times.forEach((time, row) => lines.push(rowLine(row, time, plotted)));
  return `${lines.join('\n')}\n`;
}
