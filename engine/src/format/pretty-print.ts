import type { Ast, Comment, Expr, ScaleGroup, Statement } from '../ast.ts';
import { numberText } from './number-text.ts';

/**
 * The Pretty_Printer (requirements 3.5 and 3.6): one Statement per line in DYNAMO's
 * card layout, with the Keyword in column 1 and the Body from column 7. Expressions are
 * written with the parentheses and implicit multiplications that the AST records and no
 * others. The tree is walked with an explicit stack, so an AST of any depth prints.
 */

/** The text of an expression: parentheses only where the AST has `paren` nodes. */
function expressionText(root: Expr): string {
  const out: string[] = [];
  const pending: (Expr | string)[] = [root];
  for (let item = pending.pop(); item !== undefined; item = pending.pop()) {
    if (typeof item === 'string') {
      out.push(item);
      continue;
    }
    switch (item.kind) {
      case 'num':
        out.push(numberText(item.value, false));
        break;
      case 'ref':
        out.push(item.subscript === null ? item.name : `${item.name}.${item.subscript}`);
        break;
      case 'unary':
        pending.push(item.operand, item.op);
        break;
      case 'binary':
        pending.push(item.right);
        if (!item.implicit) pending.push(item.op);
        pending.push(item.left);
        break;
      case 'paren':
        pending.push(')', item.inner, '(');
        break;
      case 'call':
        pending.push(')');
        for (let index = item.args.length - 1; index >= 0; index -= 1) {
          const argument = item.args[index];
          if (argument !== undefined) pending.push(argument);
          if (index > 0) pending.push(',');
        }
        pending.push(`${item.fn}(`);
        break;
    }
  }
  return out.join('');
}

function groupText(group: ScaleGroup): string {
  const entries = group.entries.map((entry) => `${entry.name}=${entry.symbol}`).join(',');
  if (group.scale === null) return entries;
  return `${entries}(${numberText(group.scale.low, true)},${numberText(group.scale.high, true)})`;
}

/** A Statement with a Body: the Keyword padded to column 6, the Body, then the Comment. */
function card(keyword: string, body: string, comment: Comment): string {
  const text = keyword.padEnd(6, ' ') + body;
  return comment.text.length > 0 ? `${text} ${comment.text}` : text;
}

function statementText(statement: Statement): string {
  switch (statement.kind) {
    case '*':
      return `*${statement.text}`;
    case 'NOTE':
      return statement.text.length > 0 ? `NOTE ${statement.text}` : 'NOTE';
    case 'L':
    case 'A':
      return card(statement.kind, `${statement.name}.K=${expressionText(statement.rhs)}`, statement.comment);
    case 'R':
      return card('R', `${statement.name}.KL=${expressionText(statement.rhs)}`, statement.comment);
    case 'N':
      return card('N', `${statement.name}=${expressionText(statement.rhs)}`, statement.comment);
    case 'C':
      return card('C', `${statement.name}=${numberText(statement.value, true)}`, statement.comment);
    case 'T': {
      const values = statement.values.map((value) => numberText(value, true)).join('/');
      return card('T', `${statement.name}=${values}`, statement.comment);
    }
    case 'SPEC': {
      const setting = (label: string, value: number): string => `${label}=${numberText(value, false)}`;
      const body = [
        setting('DT', statement.dt),
        setting('LENGTH', statement.length),
        setting('PRTPER', statement.prtper),
        setting('PLTPER', statement.pltper),
      ].join('/');
      return card('SPEC', body, statement.comment);
    }
    case 'PRINT':
      return card('PRINT', statement.names.map((reference) => reference.name).join(','), statement.comment);
    case 'PLOT':
      return card('PLOT', statement.groups.map(groupText).join('/'), statement.comment);
  }
}

/**
 * Model_Text for an AST: every Statement on its own line, every line ended by `\n`, and
 * no other lines. A `\r` appears only where a Comment, note or title text holds one.
 */
export function prettyPrint(ast: Ast): string {
  let text = '';
  for (const statement of ast.statements) text += `${statementText(statement)}\n`;
  return text;
}
