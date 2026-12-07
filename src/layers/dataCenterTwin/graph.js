/**
 * The estate as a graph: lookups, containment, and what fails when
 * something breaks.
 *
 * A node's inputs are its parent (hard) and its `deps`: an id (hard) or a
 * redundancy group `{ anyOf, need }`. A node goes down when its parent or
 * a hard input is down, or when fewer than `need` of a group survive. When
 * some of a group are down but enough survive, it is degraded and keeps
 * running. Pure: no imports.
 */

/**
 * Index a generated estate.
 * @param {{nodes: object[]}} estate
 */
export function indexEstate(estate) {
  const byId = new Map();
  const children = new Map();
  const dependents = new Map();
  const link = (from, to) => {
    let set = dependents.get(from);
    if (!set) dependents.set(from, (set = new Set()));
    set.add(to);
  };
  for (const node of estate.nodes) byId.set(node.id, node);
  for (const node of estate.nodes) {
    if (node.parent) {
      let list = children.get(node.parent);
      if (!list) children.set(node.parent, (list = []));
      list.push(node.id);
      link(node.parent, node.id);
    }
    for (const dep of node.deps)
      for (const input of inputsOf(dep)) link(input, node.id);
  }
  return {
    estate,
    byId,
    get: (id) => byId.get(id) ?? null,
    childrenOf: (id) => children.get(id) ?? [],
    dependentsOf: (id) => dependents.get(id) ?? EMPTY,
  };
}

const EMPTY = new Set();
const inputsOf = (dep) => (typeof dep === 'string' ? [dep] : dep.anyOf);

/**
 * Whether `node` is down, degraded or fine given the nodes down so far.
 * @returns {'down'|'degraded'|'ok'}
 */
export function nodeState(node, down) {
  if (node.parent && down.has(node.parent)) return 'down';
  let degraded = false;
  for (const dep of node.deps) {
    if (typeof dep === 'string') {
      if (down.has(dep)) return 'down';
      continue;
    }
    let lost = 0;
    for (const id of dep.anyOf) if (down.has(id)) lost++;
    if (dep.anyOf.length - lost < dep.need) return 'down';
    if (lost) degraded = true;
  }
  return degraded ? 'degraded' : 'ok';
}

/**
 * Fail `seedIds` and follow the consequences.
 * @param {ReturnType<typeof indexEstate>} index
 * @param {Iterable<string>} seedIds
 * @returns {{failed: Set<string>, impacted: Set<string>,
 *   degraded: Set<string>}} `failed` are the seeds; `impacted` went down
 *   because of them; `degraded` lost redundancy but still run.
 */
export function simulateFailure(index, seedIds) {
  const failed = new Set();
  for (const id of seedIds) if (index.byId.has(id)) failed.add(id);
  const down = new Set(failed);
  const queue = [...failed];
  const touched = new Set();
  while (queue.length) {
    const id = queue.pop();
    for (const dependentId of index.dependentsOf(id)) {
      if (down.has(dependentId)) continue;
      touched.add(dependentId);
      if (nodeState(index.byId.get(dependentId), down) === 'down') {
        down.add(dependentId);
        queue.push(dependentId);
      }
    }
  }
  const impacted = new Set();
  for (const id of down) if (!failed.has(id)) impacted.add(id);
  const degraded = new Set();
  for (const id of touched)
    if (!down.has(id) && nodeState(index.byId.get(id), down) === 'degraded')
      degraded.add(id);
  return { failed, impacted, degraded };
}

/**
 * Everything `id` runs on, transitively (parents and every input).
 * @returns {Set<string>}
 */
export function upstreamOf(index, id) {
  const seen = new Set();
  const queue = [id];
  while (queue.length) {
    const node = index.byId.get(queue.pop());
    if (!node) continue;
    const next = node.parent ? [node.parent] : [];
    for (const dep of node.deps) next.push(...inputsOf(dep));
    for (const input of next)
      if (!seen.has(input)) {
        seen.add(input);
        queue.push(input);
      }
  }
  seen.delete(id);
  return seen;
}

/** Every node contained in `id`, at any depth. */
export function descendantsOf(index, id) {
  const out = [];
  const queue = [...index.childrenOf(id)];
  while (queue.length) {
    const childId = queue.pop();
    out.push(childId);
    queue.push(...index.childrenOf(childId));
  }
  return out;
}

/** A node's direct inputs, as ids. */
export function directInputs(node) {
  const out = node.parent ? [node.parent] : [];
  for (const dep of node.deps) out.push(...inputsOf(dep));
  return out;
}

/**
 * Summaries of a failure for a card: counts of what went down by kind,
 * largest first.
 */
export function summarizeImpact(index, result, limit = 6) {
  const counts = new Map();
  for (const id of result.impacted) {
    const kind = index.byId.get(id).kind;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);
}
