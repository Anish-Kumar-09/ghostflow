import { describe, expect, it } from 'vitest';
import type { Diagnostic } from '../diagnostics.ts';
import { classifyLine, isBodyCharacter } from './line.ts';

function diagnosticOf(line: string, lineNumber = 7): Diagnostic {
  const result = classifyLine(line, lineNumber);
  if (result.kind !== 'error') throw new Error(`expected a Diagnostic for ${JSON.stringify(line)}, got ${result.kind}`);
  return result.diagnostic;
}

describe('classifyLine: empty lines (requirement 2.1)', () => {
  it('creates no Statement for an empty line or a blank-only line', () => {
    expect(classifyLine('', 1)).toEqual({ kind: 'empty' });
    expect(classifyLine('   ', 1)).toEqual({ kind: 'empty' });
    expect(classifyLine('\t \t', 1)).toEqual({ kind: 'empty' });
  });

  it('does not treat a carriage return or a form feed as a blank', () => {
    expect(classifyLine('\r', 1).kind).toBe('error');
    expect(classifyLine('\f', 1).kind).toBe('error');
  });
});

describe('classifyLine: leading blank (P_LEADING_BLANK, requirement 2.4)', () => {
  it('reports the column of the first non-blank character', () => {
    expect(diagnosticOf(' C X=1')).toMatchObject({ line: 7, column: 2, code: 'P_LEADING_BLANK' });
    expect(diagnosticOf('    NOTE x')).toMatchObject({ column: 5, code: 'P_LEADING_BLANK' });
  });

  it('counts a tab as one column', () => {
    expect(diagnosticOf('\t\tC X=1').column).toBe(3);
    expect(diagnosticOf(' \tNOTE x').column).toBe(3);
  });

  it('says that the Keyword must start in column 1 and quotes no text', () => {
    const { message } = diagnosticOf('  L X.K=1');
    expect(message).toContain('column 1');
    expect(message).not.toContain("'");
  });

  it('applies to a title as well as to an equation', () => {
    expect(diagnosticOf(' *TITLE').code).toBe('P_LEADING_BLANK');
  });
});

describe('classifyLine: title (requirement 2.3)', () => {
  it('reads the text after `*` with leading and trailing blanks removed', () => {
    expect(classifyLine('*WORKFORCE MODEL', 1)).toEqual({ kind: 'title', text: 'WORKFORCE MODEL' });
    expect(classifyLine('*   spaced title \t ', 1)).toEqual({ kind: 'title', text: 'spaced title' });
  });

  it('accepts `*` directly followed by text and `*` alone', () => {
    expect(classifyLine('*T', 1)).toEqual({ kind: 'title', text: 'T' });
    expect(classifyLine('*', 1)).toEqual({ kind: 'title', text: '' });
    expect(classifyLine('*NOTE', 1)).toEqual({ kind: 'title', text: 'NOTE' });
  });

  it('keeps a carriage return and non-ASCII text, and trims blanks only', () => {
    expect(classifyLine('*A\r', 1)).toEqual({ kind: 'title', text: 'A\r' });
    expect(classifyLine('*caf\u00E9 \u{1F600}', 1)).toEqual({ kind: 'title', text: 'caf\u00E9 \u{1F600}' });
  });
});

describe('classifyLine: unknown Leading_Word (P_UNKNOWN_KEYWORD, requirement 2.2, 2.4)', () => {
  it('reports column 1 and quotes the Leading_Word', () => {
    const diagnostic = diagnosticOf('FOO X=1');
    expect(diagnostic).toMatchObject({ line: 7, column: 1, code: 'P_UNKNOWN_KEYWORD' });
    expect(diagnostic.message).toContain("'FOO'");
  });

  it('matches Keywords exactly, including case: `l`, `Spec` and `Note` are not Keywords', () => {
    for (const line of ['l X.K=1', 'Spec DT=1', 'Note text', 'plot X=A', 'print X']) {
      expect(diagnosticOf(line).code).toBe('P_UNKNOWN_KEYWORD');
    }
    expect(diagnosticOf('Spec DT=1').message).toContain("'Spec'");
  });

  it('takes the whole word up to the first blank, so `LX.K=1` and `NOTE:` are unknown', () => {
    expect(diagnosticOf('LX.K=1').message).toContain("'LX.K=1'");
    expect(diagnosticOf('NOTE: text').message).toContain("'NOTE:'");
    expect(diagnosticOf('CX=1 comment').message).toContain("'CX=1'");
  });

  it('quotes a carriage return or a non-ASCII word as it is', () => {
    expect(diagnosticOf('\r').message).toContain("'\r'");
    expect(diagnosticOf('\u00E9 X').message).toContain("'\u00E9'");
  });
});

describe('classifyLine: note (requirement 2.3)', () => {
  it('reads the text after NOTE with leading and trailing blanks removed', () => {
    expect(classifyLine('NOTE some text', 1)).toEqual({ kind: 'note', text: 'some text' });
    expect(classifyLine('NOTE\ttabbed text  ', 1)).toEqual({ kind: 'note', text: 'tabbed text' });
    expect(classifyLine('NOTE   keeps   inner   blanks', 1)).toEqual({ kind: 'note', text: 'keeps   inner   blanks' });
  });

  it('accepts an empty NOTE with or without trailing blanks', () => {
    expect(classifyLine('NOTE', 1)).toEqual({ kind: 'note', text: '' });
    expect(classifyLine('NOTE   ', 1)).toEqual({ kind: 'note', text: '' });
  });

  it('keeps a carriage return in the note text', () => {
    expect(classifyLine('NOTE a\r', 1)).toEqual({ kind: 'note', text: 'a\r' });
  });
});

describe('classifyLine: statements with a Body (requirement 2.3)', () => {
  it('reads the Body up to the next blank and the Comment as the blank-trimmed rest', () => {
    const result = classifyLine('L INV.K=INV.J+(DT)(IN.JK-OUT.JK) (UNITS: items)', 3);
    expect(result).toEqual({
      kind: 'statement',
      keyword: 'L',
      body: 'INV.K=INV.J+(DT)(IN.JK-OUT.JK)',
      bodyColumn: 3,
      rest: ' (UNITS: items)',
      restColumn: 33,
      comment: '(UNITS: items)',
    });
  });

  it('ends the Body at the first blank, so the rest of an expression becomes the Comment', () => {
    const result = classifyLine('A Y.K=X.K+1 +2', 1);
    expect(result).toMatchObject({ kind: 'statement', body: 'Y.K=X.K+1', comment: '+2' });
  });

  it('finds the Body after several blanks and after a tab', () => {
    expect(classifyLine('C     X=5', 1)).toMatchObject({ body: 'X=5', bodyColumn: 7 });
    expect(classifyLine('C\tX=5', 1)).toMatchObject({ body: 'X=5', bodyColumn: 3 });
  });

  it('gives an empty Comment when nothing but blanks follows the Body', () => {
    expect(classifyLine('C X=5', 1)).toMatchObject({ rest: '', comment: '', restColumn: 6 });
    expect(classifyLine('C X=5   \t', 1)).toMatchObject({ comment: '' });
  });

  it('trims the Comment of blanks only and keeps a carriage return and other characters', () => {
    expect(classifyLine('C X=5   note here   ', 1)).toMatchObject({ comment: 'note here' });
    expect(classifyLine('C X=5 note\r', 1)).toMatchObject({ comment: 'note\r' });
    expect(classifyLine('C X=5 caf\u00E9 \u{1F600} #', 1)).toMatchObject({ comment: 'caf\u00E9 \u{1F600} #' });
  });

  it('accepts each Keyword that has a Body', () => {
    for (const keyword of ['L', 'R', 'A', 'C', 'N', 'T', 'SPEC', 'PRINT', 'PLOT']) {
      expect(classifyLine(`${keyword} X=1`, 1)).toMatchObject({ kind: 'statement', keyword, body: 'X=1' });
    }
  });
});

describe('classifyLine: missing Body (P_MISSING_BODY, requirement 2.4)', () => {
  it('reports column 1 and quotes the Keyword', () => {
    for (const keyword of ['L', 'C', 'SPEC', 'PRINT', 'PLOT', 'T']) {
      const diagnostic = diagnosticOf(keyword);
      expect(diagnostic).toMatchObject({ line: 7, column: 1, code: 'P_MISSING_BODY' });
      expect(diagnostic.message).toContain(`'${keyword}'`);
    }
  });

  it('applies when only blanks follow the Keyword', () => {
    expect(diagnosticOf('SPEC   ').code).toBe('P_MISSING_BODY');
    expect(diagnosticOf('PRINT\t').code).toBe('P_MISSING_BODY');
  });
});

describe('classifyLine: Body alphabet (P_BAD_CHARACTER, requirement 2.5)', () => {
  it('accepts exactly A-Z, 0-9 and + - * / ( ) . , =', () => {
    for (const character of 'AZ09+-*/().,=') expect(isBodyCharacter(character)).toBe(true);
    for (const character of ['a', 'z', '#', '_', '$', '<', ':', ' ', '\t', '\r', '\u00E9', '\u00C9']) {
      expect(isBodyCharacter(character)).toBe(false);
    }
  });

  it('reports the column of the first bad character and quotes it', () => {
    const diagnostic = diagnosticOf('A Y.K=X#K+1');
    expect(diagnostic).toMatchObject({ line: 7, column: 8, code: 'P_BAD_CHARACTER' });
    expect(diagnostic.message).toContain("'#'");
  });

  it('reports the first of several bad characters', () => {
    expect(diagnosticOf('A Y.K=X#K$1').column).toBe(8);
    expect(diagnosticOf('A y.K=1').column).toBe(3);
  });

  it('counts columns after a tab and after non-ASCII text in the Comment-free part of the line', () => {
    expect(diagnosticOf('C\tX#').column).toBe(4);
    expect(diagnosticOf('C  \tX=1#').column).toBe(8);
  });

  it('reports a carriage return in a Body but keeps it in a Comment', () => {
    const diagnostic = diagnosticOf('C X=1\r');
    expect(diagnostic).toMatchObject({ column: 6, code: 'P_BAD_CHARACTER' });
    expect(diagnostic.message).toContain("'\r'");
    expect(classifyLine('C X=1 note\r', 1)).toMatchObject({ kind: 'statement', comment: 'note\r' });
  });

  it('quotes the whole code point of a character outside the Basic Multilingual Plane', () => {
    const diagnostic = diagnosticOf('C X=\u{1F600}');
    expect(diagnostic).toMatchObject({ column: 5, code: 'P_BAD_CHARACTER' });
    expect(diagnostic.message).toContain("'\u{1F600}'");
    expect(diagnosticOf('C \u{1F600}X#').column).toBe(3);
  });

  it('does not check the Comment, which may hold any character', () => {
    expect(classifyLine('C X=1 note \u00E9 # $ \u{1F600}', 1).kind).toBe('statement');
  });

  it('is reported in place of any other defect of the same Statement', () => {
    const lines = [
      'A Y.K=X#1 (UNITS: ((',
      'A Y.K=FOO(# (UNITS: a) (UNITS: b)',
      'C X=5,6# (UNITS: 1',
    ];
    for (const line of lines) {
      const result = classifyLine(line, 1);
      expect(result.kind).toBe('error');
      if (result.kind === 'error') expect(result.diagnostic.code).toBe('P_BAD_CHARACTER');
    }
  });
});
