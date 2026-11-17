import { describe, expect, it } from 'vitest';
import type { UnitExpr } from '../ast.ts';
import { parseUnits } from './units-decl.ts';

/** The columns below assume that `rest` starts in column 20 of line 4. */
function units(rest: string) {
  return parseUnits(rest, 4, 20);
}

function expr(text: string): UnitExpr {
  const result = units(`(UNITS:${text})`);
  if (result.units === null) throw new Error(`(UNITS:${text}) is not a Units_Declaration: ${JSON.stringify(result.defect)}`);
  return result.units.expr;
}

const name = (value: string, exponent: number | null = null): UnitExpr => ({ kind: 'name', name: value, exponent });

describe('parseUnits: the declaration and its position (requirement 2.11)', () => {
  it('reads the unit expression, the raw text and the position of the `(`', () => {
    const result = units('(UNITS: prs/week)');
    expect(result.defect).toBeNull();
    expect(result.units).toEqual({
      pos: { line: 4, column: 20 },
      raw: '(UNITS: prs/week)',
      text: 'prs/week',
      expr: { kind: 'product', op: '/', left: name('prs'), right: name('week') },
    });
  });

  it('finds the declaration after other Comment text and ignores text after it', () => {
    const result = units(' weekly rate (UNITS: items) per team');
    expect(result.units?.pos).toEqual({ line: 4, column: 20 + ' weekly rate '.length });
    expect(result.units?.raw).toBe('(UNITS: items)');
    expect(result.defect).toBeNull();
  });

  it('trims blanks around the unit expression in `text` and keeps them inside', () => {
    expect(units('(UNITS:   prs / week   )').units?.text).toBe('prs / week');
    expect(units('(UNITS:\tprs\t)').units?.text).toBe('prs');
  });

  it('ends the declaration at the first `)` that closes it, so a later `)` is Comment text', () => {
    const result = units('(UNITS: prs)) more');
    expect(result.units?.raw).toBe('(UNITS: prs)');
    expect(result.defect).toBeNull();
  });

  it('returns nothing for a Comment without `(UNITS:`', () => {
    expect(units('')).toEqual({ units: null, defect: null });
    expect(units(' just a comment')).toEqual({ units: null, defect: null });
  });

  it('matches `(UNITS:` exactly, so other spellings are plain Comment text', () => {
    for (const comment of ['(units: a)', '(Units: a)', '(UNITS : a)', '( UNITS: a)', 'UNITS: a', '(UNIT: a)']) {
      expect(units(comment)).toEqual({ units: null, defect: null });
    }
  });
});

describe('parseUnits: the unit grammar of requirement 2.11', () => {
  it('applies `^` to the factor directly before it: prs/week^2 is prs/(week^2)', () => {
    expect(expr(' prs/week^2')).toEqual({ kind: 'product', op: '/', left: name('prs'), right: name('week', 2) });
  });

  it('groups `*` and `/` from the left: 1/week*prs is (1/week)*prs', () => {
    expect(expr(' 1/week*prs')).toEqual({
      kind: 'product',
      op: '*',
      left: { kind: 'product', op: '/', left: { kind: 'one', exponent: null }, right: name('week') },
      right: name('prs'),
    });
    expect(expr(' a*b/c')).toEqual({
      kind: 'product',
      op: '/',
      left: { kind: 'product', op: '*', left: name('a'), right: name('b') },
      right: name('c'),
    });
  });

  it('reads signed exponents of one or two digits and never produces -0', () => {
    expect(expr(' a^-1')).toEqual(name('a', -1));
    expect(expr(' a^+3')).toEqual(name('a', 3));
    expect(expr(' a^12')).toEqual(name('a', 12));
    expect(expr(' a^-12')).toEqual(name('a', -12));
    const zero = expr(' a^-0');
    expect(zero.kind === 'name' && Object.is(zero.exponent, 0)).toBe(true);
  });

  it('rejects an exponent without digits, with three digits, or with a blank after the sign', () => {
    for (const text of [' a^', ' a^b', ' a^100', ' a^- 1', ' a^+', ' a^1.5', ' a^^2']) {
      expect(units(`(UNITS:${text})`).defect?.code, text).toBe('P_UNITS_FORM');
    }
  });

  it('accepts blanks after UNITS:, around * / ^ and parentheses, and before the closing parenthesis', () => {
    const spaced = expr('   prs  /  week  ^  2  ');
    expect(spaced).toEqual({ kind: 'product', op: '/', left: name('prs'), right: name('week', 2) });
    expect(expr(' a ^ -1 * b')).toEqual({
      kind: 'product',
      op: '*',
      left: name('a', -1),
      right: name('b'),
    });
    expect(expr('\t( a / b )\t^\t2\t')).toEqual({
      kind: 'group',
      inner: { kind: 'product', op: '/', left: name('a'), right: name('b') },
      exponent: 2,
    });
  });

  it('reads parenthesized groups with exponents', () => {
    expect(expr(' (a/b)^2*c')).toEqual({
      kind: 'product',
      op: '*',
      left: { kind: 'group', inner: { kind: 'product', op: '/', left: name('a'), right: name('b') }, exponent: 2 },
      right: name('c'),
    });
    expect(expr(' ((a))')).toEqual({ kind: 'group', inner: { kind: 'group', inner: name('a'), exponent: null }, exponent: null });
    expect(expr(' a/(b*c)')).toEqual({
      kind: 'product',
      op: '/',
      left: name('a'),
      right: { kind: 'group', inner: { kind: 'product', op: '*', left: name('b'), right: name('c') }, exponent: null },
    });
  });

  it('reads `1` and `dimensionless` in any letter case, with exponents', () => {
    expect(expr(' 1')).toEqual({ kind: 'one', exponent: null });
    expect(expr(' 1^2')).toEqual({ kind: 'one', exponent: 2 });
    for (const word of ['dimensionless', 'Dimensionless', 'DIMENSIONLESS', 'dImEnSiOnLeSs']) {
      expect(expr(` ${word}`)).toEqual({ kind: 'dimensionless', exponent: null });
    }
    expect(expr(' dimensionless^-1')).toEqual({ kind: 'dimensionless', exponent: -1 });
  });

  it('reads a longer word that starts with dimensionless as a Unit_Name', () => {
    expect(expr(' dimensionless2')).toEqual(name('dimensionless2'));
    expect(expr(' dimensionless_')).toEqual(name('dimensionless_'));
    expect(expr(' dimensionlessx')).toEqual(name('dimensionlessx'));
    expect(expr(' dimensionless2/week')).toEqual({
      kind: 'product',
      op: '/',
      left: name('dimensionless2'),
      right: name('week'),
    });
  });

  it('reads Unit_Names of ASCII letters, digits and underscores and keeps their case', () => {
    expect(expr(' items_done2')).toEqual(name('items_done2'));
    expect(expr(' PRS/Week')).toEqual({ kind: 'product', op: '/', left: name('PRS'), right: name('Week') });
    expect(expr(' a1')).toEqual(name('a1'));
  });

  it('rejects text that is not a unit expression', () => {
    const malformed = [
      '',
      ' ',
      ' prs/',
      ' /prs',
      ' *prs',
      ' prs*',
      ' prs week',
      ' prs//week',
      ' prs/(week',
      ' (prs',
      ' ()',
      ' 2x',
      ' 10',
      ' 1.5',
      ' _x',
      ' prs:week',
      ' \u00E9',
      ' a b',
      ' a(b)',
      ' (a)(b)',
      ' (a) b',
    ];
    for (const text of malformed) {
      const result = units(`(UNITS:${text})`);
      expect(result.units, JSON.stringify(text)).toBeNull();
      expect(result.defect?.code, JSON.stringify(text)).toBe('P_UNITS_FORM');
    }
  });

  it('rejects a declaration that is never closed', () => {
    for (const comment of ['(UNITS:', '(UNITS: prs', '(UNITS: prs/week ', '(UNITS: (a/b', '(UNITS: a^2']) {
      expect(units(comment).defect?.code, comment).toBe('P_UNITS_FORM');
    }
  });

  it('parses 5 000 nested groups and a chain of 50 000 factors without a stack overflow', () => {
    const nested = units(`(UNITS: ${'('.repeat(5000)}a${')'.repeat(5000)})`);
    expect(nested.defect).toBeNull();
    expect(nested.units).not.toBeNull();
    const chain = units(`(UNITS: ${Array.from({ length: 50000 }, () => 'a').join('*')})`);
    expect(chain.defect).toBeNull();
    expect(chain.units).not.toBeNull();
    expect(units(`(UNITS: ${'('.repeat(50000)}`).defect?.code).toBe('P_UNITS_FORM');
  });
});

describe('parseUnits: defects (requirement 2.12, 3.3)', () => {
  it('reports a malformed `(UNITS:` at its `(` and quotes the text up to and including the next `)`', () => {
    const result = units('note (UNITS: prs//week) tail');
    expect(result.units).toBeNull();
    expect(result.defect).toMatchObject({
      code: 'P_UNITS_FORM',
      column: 20 + 'note '.length,
      quoted: '(UNITS: prs//week)',
    });
    expect(result.defect?.message).toContain("'(UNITS: prs//week)'");
  });

  it('quotes to the end of the line when no `)` follows', () => {
    const result = units(' (UNITS: prs  ');
    expect(result.defect).toMatchObject({ code: 'P_UNITS_FORM', column: 21, quoted: '(UNITS: prs  ' });
  });

  it('quotes up to the first `)` even when it is inside the unit expression', () => {
    expect(units('(UNITS: (a b) c)').defect?.quoted).toBe('(UNITS: (a b)');
  });

  it('reports a second declaration at the second `(` with its own code', () => {
    const result = units('(UNITS: a) and (UNITS: b)');
    expect(result.units?.text).toBe('a');
    expect(result.defect).toMatchObject({
      code: 'P_SECOND_UNITS',
      column: 20 + '(UNITS: a) and '.length,
      quoted: '(UNITS: b)',
    });
    expect(result.defect?.message).toContain("'(UNITS: b)'");
  });

  it('reports a malformed second occurrence as the second declaration', () => {
    const result = units('(UNITS: a) (UNITS: b/)');
    expect(result.defect).toMatchObject({ code: 'P_SECOND_UNITS', column: 20 + '(UNITS: a) '.length });
  });

  it('reports only the second of three occurrences', () => {
    const result = units('(UNITS: a) (UNITS: b) (UNITS: c)');
    expect(result.defect).toMatchObject({ code: 'P_SECOND_UNITS', column: 20 + '(UNITS: a) '.length });
  });

  it('reports a malformed first occurrence only, even when a valid second one follows', () => {
    const result = units('(UNITS: ) (UNITS: b)');
    expect(result.defect).toMatchObject({ code: 'P_UNITS_FORM', column: 20 });
    expect(result.units).toBeNull();
  });

  it('reports a nested `(UNITS:` inside a declaration as a malformed first occurrence', () => {
    const result = units('(UNITS: (UNITS: a))');
    expect(result.defect).toMatchObject({ code: 'P_UNITS_FORM', column: 20 });
  });

  it('states what was expected in the message', () => {
    expect(units('(UNITS: )').defect?.message).toContain('unit expression');
    expect(units('(UNITS: a) (UNITS: b)').defect?.message).toContain('at most one');
  });
});
