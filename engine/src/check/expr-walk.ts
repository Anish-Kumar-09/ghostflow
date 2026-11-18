import type { Expr } from '../ast.ts';

/** The operands of an expression node, left to right: none for a literal or a reference. */
export function childrenOf(node: Expr): readonly Expr[] {
  switch (node.kind) {
    case 'unary':
      return [node.operand];
    case 'paren':
      return [node.inner];
    case 'binary':
      return [node.left, node.right];
    case 'call':
      return node.args;
    case 'num':
    case 'ref':
      return [];
  }
}

/**
 * Visits every node of an expression in source order (a node before its children, the
 * children left to right) with an explicit stack, so an expression of any depth is walked
 * without recursion. `parent` is the node that holds the visited one, or null for the root.
 */
export function walkExpr(root: Expr, visit: (node: Expr, parent: Expr | null) => void): void {
  const pending: { readonly node: Expr; readonly parent: Expr | null }[] = [{ node: root, parent: null }];
  for (let item = pending.pop(); item !== undefined; item = pending.pop()) {
    const { node, parent } = item;
    visit(node, parent);
    switch (node.kind) {
      case 'unary':
        pending.push({ node: node.operand, parent: node });
        break;
      case 'binary':
        pending.push({ node: node.right, parent: node }, { node: node.left, parent: node });
        break;
      case 'paren':
        pending.push({ node: node.inner, parent: node });
        break;
      case 'call':
        for (let index = node.args.length - 1; index >= 0; index -= 1) {
          const argument = node.args[index];
          if (argument !== undefined) pending.push({ node: argument, parent: node });
        }
        break;
      case 'num':
      case 'ref':
        break;
    }
  }
}
