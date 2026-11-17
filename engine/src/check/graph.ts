/**
 * Graph algorithms for the evaluation order (requirement 5). They are iterative, so a long
 * chain of dependencies cannot overflow the stack. A node's `rank` is its place in the
 * tie-break order: of two nodes that are ready the lower rank is placed first, and the
 * dependencies of a node are visited in rank order.
 */

export interface GraphNode<T> {
  readonly rank: number;
  readonly payload: T;
  /** The nodes that this node depends on, each once, in rank order. */
  readonly dependencies: GraphNode<T>[];
}

/** One node per payload, ranked in the order given and without dependencies yet. */
export function createNodes<T>(payloads: readonly T[]): GraphNode<T>[] {
  return payloads.map((payload, rank) => ({ rank, payload, dependencies: [] }));
}

/** Records that `node` depends on each of `targets`, once each, in rank order. Call it once for each node. */
export function dependOn<T>(node: GraphNode<T>, targets: Iterable<GraphNode<T>>): void {
  const distinct = [...new Set(targets)].sort((a, b) => a.rank - b.rank);
  for (const target of distinct) node.dependencies.push(target);
}

/** Removes and returns the ready node with the lowest rank. */
function takeLowest<T>(ready: GraphNode<T>[]): GraphNode<T> | undefined {
  let lowest = -1;
  ready.forEach((node, index) => {
    const best = ready[lowest];
    if (best === undefined || node.rank < best.rank) lowest = index;
  });
  return lowest === -1 ? undefined : ready.splice(lowest, 1)[0];
}

/**
 * Kahn's algorithm: the nodes in an order in which each node comes after every node it
 * depends on, taking the ready node with the lowest rank at each place. The nodes on a
 * cycle, and the nodes that depend on one, are not placed.
 */
export function placeNodes<T>(nodes: readonly GraphNode<T>[]): GraphNode<T>[] {
  const waiting = new Map<GraphNode<T>, number>();
  const dependents = new Map<GraphNode<T>, GraphNode<T>[]>();
  for (const node of nodes) {
    waiting.set(node, node.dependencies.length);
    dependents.set(node, []);
  }
  for (const node of nodes) {
    for (const dependency of node.dependencies) dependents.get(dependency)?.push(node);
  }

  const ready = nodes.filter((node) => node.dependencies.length === 0);
  const placed: GraphNode<T>[] = [];
  for (let next = takeLowest(ready); next !== undefined; next = takeLowest(ready)) {
    placed.push(next);
    for (const dependent of dependents.get(next) ?? []) {
      const remaining = (waiting.get(dependent) ?? 1) - 1;
      waiting.set(dependent, remaining);
      if (remaining === 0) ready.push(dependent);
    }
  }
  return placed;
}

/**
 * The Cycle_Groups among the nodes that `placeNodes` could not place (`unplaced`, in rank
 * order): the strongly connected components, found with Tarjan's algorithm, that hold more
 * than one node or one node that depends on itself. Each group lists its nodes in rank
 * order, and the groups follow the rank of their first node.
 */
export function cycleGroups<T>(unplaced: readonly GraphNode<T>[]): GraphNode<T>[][] {
  interface Frame {
    readonly node: GraphNode<T>;
    readonly discovery: number;
    low: number;
    next: number;
  }
  const candidates = new Set(unplaced);
  const discovery = new Map<GraphNode<T>, number>();
  const onStack = new Set<GraphNode<T>>();
  const stack: GraphNode<T>[] = [];
  const groups: GraphNode<T>[][] = [];

  const open = (node: GraphNode<T>): Frame => {
    const index = discovery.size;
    discovery.set(node, index);
    onStack.add(node);
    stack.push(node);
    return { node, discovery: index, low: index, next: 0 };
  };

  for (const root of unplaced) {
    if (discovery.has(root)) continue;
    const frames: Frame[] = [open(root)];
    for (let frame = frames.at(-1); frame !== undefined; frame = frames.at(-1)) {
      const target = frame.node.dependencies[frame.next];
      if (target !== undefined) {
        frame.next += 1;
        if (!candidates.has(target)) continue;
        const seen = discovery.get(target);
        if (seen === undefined) frames.push(open(target));
        else if (onStack.has(target)) frame.low = Math.min(frame.low, seen);
        continue;
      }

      frames.pop();
      if (frame.low === frame.discovery) {
        const members: GraphNode<T>[] = [];
        for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
          onStack.delete(member);
          members.push(member);
          if (member === frame.node) break;
        }
        const [only] = members;
        if (members.length > 1 || (only !== undefined && only.dependencies.includes(only))) {
          groups.push(members.sort((a, b) => a.rank - b.rank));
        }
      }
      const parent = frames.at(-1);
      if (parent !== undefined) parent.low = Math.min(parent.low, frame.low);
    }
  }
  return groups.sort((a, b) => (a[0]?.rank ?? 0) - (b[0]?.rank ?? 0));
}

/**
 * The shortest cycle through `start` inside `group`, found by breadth-first search with the
 * dependencies of each node visited in rank order: `start`, then each node that the one
 * before it depends on, the last node depending on `start`. A node that depends on itself
 * gives `[start]`.
 */
export function shortestCycle<T>(start: GraphNode<T>, group: ReadonlySet<GraphNode<T>>): GraphNode<T>[] {
  const reachedFrom = new Map<GraphNode<T>, GraphNode<T>>();
  const queue: GraphNode<T>[] = [start];
  for (let head = 0; head < queue.length; head += 1) {
    const node = queue[head];
    if (node === undefined) break;
    for (const next of node.dependencies) {
      if (!group.has(next)) continue;
      if (next === start) {
        const path: GraphNode<T>[] = [];
        for (let at: GraphNode<T> | undefined = node; at !== undefined && at !== start; at = reachedFrom.get(at)) {
          path.push(at);
        }
        path.push(start);
        return path.reverse();
      }
      if (!reachedFrom.has(next)) {
        reachedFrom.set(next, node);
        queue.push(next);
      }
    }
  }
  return [start]; // not reached for a Cycle_Group, which always leads back to `start`
}
