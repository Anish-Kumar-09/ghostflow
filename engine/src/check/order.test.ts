import { describe, expect, it } from 'vitest';
import { BASE_MODEL, diagnosticsOf, edit, modelOf, summary, withLines } from '../testing/base-model.testutil.ts';
import type { CheckedModel } from './checked-model.ts';

const LINE = BASE_MODEL.length;

/** The Initialization_Order as `kind:name:line` strings. */
function itemsOf(model: CheckedModel): string[] {
  return model.initializationOrder.map((item) => `${item.kind}:${item.name}:${item.line}`);
}

/** A model that is valid in every other respect, written line by line. */
function modelText(...lines: string[]): string {
  return ['*ORDER TEST', 'SPEC DT=1/LENGTH=10/PRTPER=2/PLTPER=1 (UNITS: week)', ...lines].join('\n');
}

describe('Auxiliary_Order (requirement 5.1)', () => {
  it('lists the Auxiliary of the base model, and gives the base model its Initialization_Order', () => {
    const model = modelOf(BASE_MODEL.join('\n'));
    expect(model.auxiliaryOrder).toEqual(['COVER']);
    expect(itemsOf(model)).toEqual([
      'constant:RATE:3',
      'constant:CAP:4',
      'constant:LAGT:5',
      'constant:STOCK0:6',
      'initial:INV:9',
      'step0:IN:10',
      'step0:OUT:11',
      'step0:COVER:12',
    ]);
  });

  it('puts each Auxiliary after the Auxiliaries it references with .K, the earliest A Equation first', () => {
    const model = modelOf(
      withLines(
        'A AUXC.K=AUXB.K+AUXA.K (UNITS: 1)', // 15
        'A AUXB.K=AUXA.K (UNITS: 1)', // 16
        'A AUXA.K=COVER.K (UNITS: 1)', // 17
        'A AUXD.K=COVER.K (UNITS: 1)', // 18
      ),
    );
    expect(model.auxiliaryOrder).toEqual(['COVER', 'AUXA', 'AUXB', 'AUXC', 'AUXD']);
  });

  it('breaks ties by source line, not by Name', () => {
    const model = modelOf(edit((lines) => void lines.splice(7, 0, 'A ZZZ.K=INV.K (UNITS: items)')));
    expect(model.auxiliaryOrder).toEqual(['ZZZ', 'COVER']);
  });

  it('adds no dependency for a reference to a Level, a Rate or a constant', () => {
    const model = modelOf(
      edit((lines) => void lines.splice(2, 0, 'A SEES.K=INV.K+(OUT.JK*LAGT)+STOCK0 (UNITS: items)')),
    );
    expect(model.auxiliaryOrder).toEqual(['SEES', 'COVER']);
  });

  it('gives an Auxiliary defined by SMOOTH no same-step dependency', () => {
    const model = modelOf(
      withLines(
        'A SM.K=SMOOTH(AUXA.K,LAGT) (UNITS: 1)', // 15
        'A AUXA.K=COVER.K (UNITS: 1)', // 16
      ),
    );
    expect(model.auxiliaryOrder).toEqual(['COVER', 'SM', 'AUXA']);
  });

  it('counts a reference inside a Built_In argument as a dependency', () => {
    const model = modelOf(
      withLines(
        'A FIRST.K=MAX(SECOND.K,0*COVER.K) (UNITS: 1)', // 15
        'A SECOND.K=COVER.K (UNITS: 1)', // 16
      ),
    );
    expect(model.auxiliaryOrder).toEqual(['COVER', 'SECOND', 'FIRST']);
  });
});

describe('Initialization_Order (requirement 5.2)', () => {
  it('orders constants, initial values, step-0 values and initial states by their dependencies', () => {
    const model = modelOf(
      modelText(
        'A COVER.K=INV.K/STOCK0 (UNITS: 1)', // 3
        'A SM.K=SMOOTH(COVER.K,LAGT) (UNITS: 1)', // 4
        'R OUT.KL=MIN(INV.K/DT,CAP) (UNITS: items/week)', // 5
        'R FLOW.KL=DELAY3(IN.JK,LAGT) (UNITS: items/week)', // 6
        'R IN.KL=RATE (UNITS: items/week)', // 7
        'N IN=RATE (UNITS: items/week)', // 8
        'L INV.K=INV.J+(DT)(FLOW.JK-OUT.JK) (UNITS: items)', // 9
        'N INV=STOCK0 (UNITS: items)', // 10
        'N STOCK0=RATE*LAGT (UNITS: items)', // 11
        'C RATE=5 (UNITS: items/week)', // 12
        'C CAP=4 (UNITS: items/week)', // 13
        'C LAGT=6 (UNITS: week)', // 14
      ),
    );
    expect(itemsOf(model)).toEqual([
      'constant:RATE:12',
      'step0:IN:7',
      'initial:IN:8',
      'constant:CAP:13',
      'constant:LAGT:14',
      'state:FLOW:6',
      'step0:FLOW:6',
      'constant:STOCK0:11',
      'initial:INV:10',
      'step0:COVER:3',
      'state:SM:4',
      'step0:SM:4',
      'step0:OUT:5',
    ]);
    expect(model.auxiliaryOrder).toEqual(['COVER', 'SM']);
  });

  it('lists each item once and puts the initial state of a call before its step-0 value', () => {
    const model = modelOf(
      withLines('R DEL1.KL=DELAY1(IN.JK,LAGT) (UNITS: items/week)', 'A SMO.K=SMOOTH(DEL1.JK,LAGT) (UNITS: items/week)'),
    );
    const items = itemsOf(model);
    expect(new Set(items).size).toBe(items.length);
    expect(items.indexOf('state:DEL1:15')).toBeGreaterThanOrEqual(0);
    expect(items.indexOf('state:DEL1:15')).toBeLessThan(items.indexOf('step0:DEL1:15'));
    expect(items.indexOf('state:SMO:16')).toBeLessThan(items.indexOf('step0:SMO:16'));
    expect(items.indexOf('step0:IN:10')).toBeLessThan(items.indexOf('state:DEL1:15'));
  });

  it('supplies a Rate with an N Equation by that Equation, and a Rate without one by its step-0 value', () => {
    const model = modelOf(
      modelText(
        'A SEENP.K=PLAIN.JK (UNITS: items/week)', // 3
        'A SEENN.K=WITHN.JK (UNITS: items/week)', // 4
        'R PLAIN.KL=LATE (UNITS: items/week)', // 5
        'R WITHN.KL=LATE (UNITS: items/week)', // 6
        'N WITHN=RATE (UNITS: items/week)', // 7
        'N LATE=RATE*2 (UNITS: items/week)', // 8
        'C RATE=5 (UNITS: items/week)', // 9
      ),
    );
    expect(itemsOf(model)).toEqual([
      'constant:RATE:9',
      'initial:WITHN:7',
      'step0:SEENN:4', // needs only the N Equation of WITHN, not its step-0 value
      'constant:LATE:8',
      'step0:PLAIN:5',
      'step0:SEENP:3', // needs the step-0 value of PLAIN
      'step0:WITHN:6',
    ]);
  });

  it('orders a Computed_Constant after the constants it uses, wherever it is written', () => {
    const model = modelOf(withLines('N EARLY=LATE*2 (UNITS: items)', 'N LATE=STOCK0 (UNITS: items)'));
    const items = itemsOf(model);
    expect(items.indexOf('constant:STOCK0:6')).toBeLessThan(items.indexOf('constant:LATE:16'));
    expect(items.indexOf('constant:LATE:16')).toBeLessThan(items.indexOf('constant:EARLY:15'));
  });
});

describe('simultaneous equations (requirement 5.3)', () => {
  it('reports an Auxiliary that references itself as a cycle of one, at its A Equation', () => {
    const found = diagnosticsOf(edit((lines) => void (lines[11] = 'A COVER.K=COVER.K+1 (UNITS: 1)')));
    expect(summary(found)).toEqual(['12:3:C_SIMULTANEOUS']);
    expect(found[0]?.cycle).toEqual([{ name: 'COVER', line: 12 }]);
    expect(found[0]?.message).toContain('COVER (line 12)');
  });

  it('lists the Names and lines of a cycle in cycle order, starting with the earliest A Equation', () => {
    const found = diagnosticsOf(
      withLines(
        'A QQ.K=PP.K (UNITS: 1)', // 15
        'A RR.K=QQ.K (UNITS: 1)', // 16
        'A PP.K=RR.K (UNITS: 1)', // 17
      ),
    );
    expect(summary(found)).toEqual(['15:3:C_SIMULTANEOUS']);
    expect(found[0]?.cycle).toEqual([
      { name: 'QQ', line: 15 },
      { name: 'PP', line: 17 },
      { name: 'RR', line: 16 },
    ]);
    expect(found[0]?.message).toContain('QQ (line 15), PP (line 17), RR (line 16)');
  });

  it('lists the shortest cycle of a Cycle_Group, not every member', () => {
    const found = diagnosticsOf(
      withLines(
        'A PP.K=QQ.K+RR.K (UNITS: 1)', // 15
        'A QQ.K=RR.K (UNITS: 1)', // 16
        'A RR.K=PP.K (UNITS: 1)', // 17
      ),
    );
    expect(summary(found)).toEqual(['15:3:C_SIMULTANEOUS']);
    expect(found[0]?.cycle).toEqual([
      { name: 'PP', line: 15 },
      { name: 'RR', line: 17 },
    ]);
  });

  it('reports each Cycle_Group once, and not the Auxiliaries that only depend on a cycle', () => {
    const found = diagnosticsOf(
      withLines(
        'A AA.K=BB.K (UNITS: 1)', // 15
        'A BB.K=AA.K (UNITS: 1)', // 16
        'A CC.K=CC.K (UNITS: 1)', // 17
        'A DD.K=AA.K (UNITS: 1)', // 18
      ),
    );
    expect(summary(found)).toEqual(['15:3:C_SIMULTANEOUS', '17:3:C_SIMULTANEOUS']);
    expect(found.map((d) => d.cycle?.map((member) => member.name))).toEqual([['AA', 'BB'], ['CC']]);
  });

  it('reports a cycle of Auxiliaries not defined by SMOOTH once, as C_SIMULTANEOUS only', () => {
    const found = diagnosticsOf(withLines('A AA.K=BB.K+COVER.K (UNITS: 1)', 'A BB.K=AA.K (UNITS: 1)'));
    expect(found.map((d) => d.code)).toEqual(['C_SIMULTANEOUS']);
  });

  it('reports a cycle next to the Diagnostics of other passes, in one call and in order', () => {
    const text = withLines('A PP.K=QQ.K (UNITS: 1)', 'A QQ.K=PP.K+MISSING.K (UNITS: 1)');
    const column = (text.split('\n')[LINE + 1] ?? '').indexOf('MISSING') + 1;
    expect(summary(diagnosticsOf(text))).toEqual([`${LINE + 1}:3:C_SIMULTANEOUS`, `${LINE + 2}:${column}:C_UNDEFINED`]);
  });

  it('ignores Equations that an earlier Diagnostic excluded', () => {
    const found = diagnosticsOf(withLines('A COVER.K=COVER.K+1 (UNITS: 1)'));
    expect(summary(found)).toEqual([`${LINE + 1}:3:C_DUPLICATE`]);
  });

  it('orders and reports chains of any length without recursion', () => {
    const count = 30000;
    const chain = Array.from({ length: count }, (_, index) => `A Z${index + 1}.K=Z${index + 2}.K (UNITS: 1)`);
    chain[count - 1] = `A Z${count}.K=COVER.K (UNITS: 1)`;
    const model = modelOf([...BASE_MODEL, ...chain].join('\n'));
    expect(model.auxiliaryOrder).toHaveLength(count + 1);
    expect(model.auxiliaryOrder.slice(0, 3)).toEqual(['COVER', `Z${count}`, `Z${count - 1}`]);

    const loop = chain.slice(0, count - 1);
    loop.push(`A Z${count}.K=Z1.K (UNITS: 1)`);
    const found = diagnosticsOf([...BASE_MODEL, ...loop].join('\n'));
    expect(summary(found)).toEqual([`${LINE + 1}:3:C_SIMULTANEOUS`]);
    expect(found[0]?.cycle).toHaveLength(count);
    expect(found[0]?.cycle?.[1]).toEqual({ name: 'Z2', line: LINE + 2 });
  });
});

describe('initial-value cycles (requirement 5.4)', () => {
  it('reports a cycle through the N Equation of a Level, at that Equation, with the remedies', () => {
    const found = diagnosticsOf(edit((lines) => void (lines[8] = 'N INV=COVER*STOCK0 (UNITS: items)')));
    expect(summary(found)).toEqual(['9:3:C_INITIAL_CYCLE']);
    expect(found[0]?.cycle).toEqual([
      { name: 'INV', line: 9 },
      { name: 'COVER', line: 12 },
    ]);
    const message = found[0]?.message ?? '';
    expect(message).toContain('INV (line 9), COVER (line 12)');
    expect(message).toContain('write a new or different N Equation for INV');
    expect(message).toContain('change one of the listed Equations');
  });

  it('accepts the model once either remedy is applied', () => {
    const changedEquation = edit((lines) => {
      lines[8] = 'N INV=COVER*STOCK0 (UNITS: items)';
      lines[11] = 'A COVER.K=RATE/CAP (UNITS: 1)';
    });
    const model = modelOf(changedEquation);
    const items = itemsOf(model);
    expect(items.indexOf('step0:COVER:12')).toBeLessThan(items.indexOf('initial:INV:9'));
    expect(modelOf(edit((lines) => void (lines[8] = 'N INV=STOCK0 (UNITS: items)'))).auxiliaryOrder).toEqual(['COVER']);
  });

  it('reports a Level whose N Equation references the Level', () => {
    const found = diagnosticsOf(edit((lines) => void (lines[8] = 'N INV=INV (UNITS: items)')));
    expect(summary(found)).toEqual(['9:3:C_INITIAL_CYCLE']);
    expect(found[0]?.cycle).toEqual([{ name: 'INV', line: 9 }]);
    expect(found[0]?.message).toContain('depends on itself');
  });

  it('reports a Rate that references itself with .JK and has no N Equation, and accepts one with an N Equation', () => {
    const text = edit((lines) => void (lines[9] = 'R IN.KL=IN.JK+RATE (UNITS: items/week)'));
    const found = diagnosticsOf(text);
    expect(summary(found)).toEqual(['10:3:C_INITIAL_CYCLE']);
    expect(found[0]?.cycle).toEqual([{ name: 'IN', line: 10 }]);
    expect(found[0]?.message).toContain('write a new or different N Equation for IN');

    const model = modelOf(`${text}\nN IN=RATE (UNITS: items/week)`);
    expect(itemsOf(model)).toContain('initial:IN:15');
  });

  it('reports a cycle through a Rate without an N Equation and a Level, listing both as places for an N Equation', () => {
    const found = diagnosticsOf(
      edit((lines) => {
        lines[8] = 'N INV=IN*LAGT (UNITS: items)';
        lines[9] = 'R IN.KL=INV.K/LAGT (UNITS: items/week)';
      }),
    );
    expect(summary(found)).toEqual(['9:3:C_INITIAL_CYCLE']);
    expect(found[0]?.cycle).toEqual([
      { name: 'INV', line: 9 },
      { name: 'IN', line: 10 },
    ]);
    expect(found[0]?.message).toContain('write a new or different N Equation for one of INV, IN');
  });

  it('reports a cycle of Computed_Constants, and one that references itself', () => {
    const found = diagnosticsOf(withLines('N AA=BB*2 (UNITS: items)', 'N BB=AA (UNITS: items)', 'N CC=CC (UNITS: items)'));
    expect(summary(found)).toEqual([`${LINE + 1}:3:C_INITIAL_CYCLE`, `${LINE + 3}:3:C_INITIAL_CYCLE`]);
    expect(found[0]?.cycle).toEqual([
      { name: 'AA', line: LINE + 1 },
      { name: 'BB', line: LINE + 2 },
    ]);
    expect(found[0]?.message).toContain('for one of AA, BB');
    expect(found[1]?.cycle).toEqual([{ name: 'CC', line: LINE + 3 }]);
  });

  it('breaks a loop through an Auxiliary only for same-step dependencies when it is defined by SMOOTH', () => {
    const found = diagnosticsOf(
      withLines(
        'A SM.K=SMOOTH(XX.K,LAGT) (UNITS: 1)', // 15
        'A XX.K=SM.K (UNITS: 1)', // 16
      ),
    );
    expect(found.map((d) => d.code)).toEqual(['C_INITIAL_CYCLE']);
    expect(summary(found)).toEqual([`${LINE + 1}:3:C_INITIAL_CYCLE`]);
    expect(found[0]?.cycle).toEqual([
      { name: 'SM', line: LINE + 1 },
      { name: 'XX', line: LINE + 2 },
    ]);
    expect(found[0]?.message).not.toContain('N Equation');
    expect(found[0]?.message).toContain('change one of the listed Equations');
  });

  it('lists a DELAY Rate once although its initial state and its step-0 value are both in the cycle', () => {
    const found = diagnosticsOf(
      withLines(
        'R DEL.KL=DELAY3(OTHER.JK,LAGT) (UNITS: items/week)', // 15
        'R OTHER.KL=DEL.JK (UNITS: items/week)', // 16
      ),
    );
    expect(summary(found)).toEqual([`${LINE + 1}:3:C_INITIAL_CYCLE`]);
    expect(found[0]?.cycle).toEqual([
      { name: 'DEL', line: LINE + 1 },
      { name: 'OTHER', line: LINE + 2 },
    ]);
    expect(found[0]?.message).toContain('write a new or different N Equation for OTHER,');
  });

  it('offers no N Equation for a Rate defined by DELAY1', () => {
    const found = diagnosticsOf(withLines('R DEL.KL=DELAY1(DEL.JK,LAGT) (UNITS: items/week)'));
    expect(summary(found)).toEqual([`${LINE + 1}:3:C_INITIAL_CYCLE`]);
    expect(found[0]?.cycle).toEqual([{ name: 'DEL', line: LINE + 1 }]);
    expect(found[0]?.message).not.toContain('N Equation');
  });

  it('lists the Names of a longer cycle in cycle order', () => {
    const found = diagnosticsOf(
      withLines(
        'N LATE=EARLY*2 (UNITS: items)', // 15
        'N EARLY=MIDDLE (UNITS: items)', // 16
        'N MIDDLE=LATE (UNITS: items)', // 17
      ),
    );
    expect(summary(found)).toEqual([`${LINE + 1}:3:C_INITIAL_CYCLE`]);
    expect(found[0]?.cycle?.map((member) => member.name)).toEqual(['LATE', 'EARLY', 'MIDDLE']);
  });

  it('starts the cycle with the Name whose Equation comes first, even when an item of a later Equation starts the search', () => {
    // The search starts at the N Equation of INV (line 10), the earliest item of a Level, Rate,
    // Computed_Constant or SMOOTH Auxiliary; PRE (line 8) is an Auxiliary, so its Equation is earlier.
    const found = diagnosticsOf(
      edit((lines) => {
        lines.splice(7, 0, 'A PRE.K=INV.K/STOCK0 (UNITS: 1)');
        lines[9] = 'N INV=PRE*STOCK0 (UNITS: items)';
      }),
    );
    expect(summary(found)).toEqual(['8:3:C_INITIAL_CYCLE']);
    expect(found[0]?.cycle).toEqual([
      { name: 'PRE', line: 8 },
      { name: 'INV', line: 10 },
    ]);
  });

  it('ignores an N Equation that an earlier Diagnostic excluded', () => {
    const found = diagnosticsOf(withLines('N INV=COVER*STOCK0 (UNITS: items)'));
    expect(summary(found)).toEqual([`${LINE + 1}:3:C_INITIAL_DUPLICATE`]);
  });
});
