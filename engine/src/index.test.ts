import { describe, expect, it } from 'vitest';
import * as engine from './index.ts';
import { ENGINE_SEMANTICS_VERSION, parse } from './index.ts';

describe('engine public API', () => {
  it('exports the Engine_Semantics_Version as a positive integer', () => {
    expect(Number.isInteger(ENGINE_SEMANTICS_VERSION)).toBe(true);
    expect(ENGINE_SEMANTICS_VERSION).toBeGreaterThan(0);
  });

  it('starts at version 1', () => {
    expect(ENGINE_SEMANTICS_VERSION).toBe(1);
  });

  it('exports the Parser', () => {
    expect(typeof parse).toBe('function');
    expect(parse('')).toEqual({ ok: true, ast: { statements: [] }, normalizedText: '' });
  });

  it('exports every named export that requirement 1.3 lists', () => {
    // The Parser, Pretty_Printer, Checker, Interpreter and Line_Printer, the Given_Constant listing, and the version.
    for (const name of ['parse', 'prettyPrint', 'check', 'run', 'linePrint', 'listGivenConstants'] as const) {
      expect(typeof engine[name], name).toBe('function');
    }
    expect(engine.ENGINE_SEMANTICS_VERSION).toBe(ENGINE_SEMANTICS_VERSION);
  });

  it('takes a Model_Text to a plot through the exported functions alone', () => {
    const text = [
      '*API TEST',
      'SPEC DT=1/LENGTH=4/PRTPER=0/PLTPER=1 (UNITS: week)',
      'C RATE=3 (UNITS: items/week)',
      'L STOCK.K=STOCK.J+(DT)(IN.JK) (UNITS: items)',
      'N STOCK=0 (UNITS: items)',
      'R IN.KL=RATE (UNITS: items/week)',
      'PLOT STOCK=S(0,12)',
    ].join('\n');
    const parsed = engine.parse(text);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    expect(engine.prettyPrint(parsed.ast).split('\n').length).toBeGreaterThan(7);
    const checked = engine.check(parsed);
    if (!checked.ok) throw new Error(JSON.stringify(checked.diagnostics));
    expect(engine.listGivenConstants(checked.model).map((entry) => [entry.name, entry.value])).toEqual([['RATE', 3]]);
    const outcome = engine.run(checked.model);
    if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
    expect(outcome.result.variables.find((variable) => variable.name === 'STOCK')?.values).toEqual([0, 3, 6, 9, 12]);
    const lines = engine.linePrint(outcome.result, 0).split('\n');
    expect(lines[0]).toBe(`API TEST ${outcome.result.runId}`);
    expect(lines).toHaveLength(1 + 1 + 1 + 5 + 1); // title, legend, scale line, five rows, and the empty text after the last `\n`
  });
});
