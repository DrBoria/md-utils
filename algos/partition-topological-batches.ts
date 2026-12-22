"use strict";

// packages/utils/algos/partition-topological-batches.ts — split nodes into
// batches in topological order (§2.3 "Single-pass IndexRunner", step 1: "files
// are cut into batches of 200 in topological order: the imported before the
// importer"). Pure function: inputs are node ids and a dependency function;
// no domain names and no lists in code (batchSize is a parameter).
//
// Edge orientation: "imported before importer" means a node's dependencies come
// first. A cycle is broken deterministically: edges leading into an already
// visited node are not counted, and the remaining nodes are added in increasing
// id order — when walking from the smallest id, the cycle breaks at its smallest
// node.

/**
 * Split `fileIds` into batches of at most `batchSize` in "dependencies before
 * dependents" order.
 *
 * - `importsOf(id)` lists the dependencies of `id`; references to nodes outside
 *   `fileIds` are ignored (the graph is built only over the given set);
 * - traversal is Kahn's algorithm with a queue re-sorted in increasing id order
 *   (determinism: same input, same output);
 * - a cycle is broken by dropping edges into already-visited nodes.
 *
 * @param fileIds - all nodes of the partition; duplicates are collapsed
 * @param importsOf - dependencies of each node (empty if it has none)
 * @param batchSize - maximum batch size, integer >= 1
 */
export function partitionTopologicalBatches<N>(
	fileIds: readonly N[],
	importsOf: (id: N) => readonly N[],
	batchSize: number,
): readonly (readonly N[])[] {
	if (!Number.isInteger(batchSize) || batchSize < 1) {
		throw new Error(`partitionTopologicalBatches: batchSize must be an integer >= 1, got ${String(batchSize)}`);
	}
	// Unique and stable order of nodes: traversal is deterministic for any input.
	const unique: N[] = [];
	const seenIds = new Set<N>();
	for (const id of fileIds) {
		if (seenIds.has(id)) continue;
		seenIds.add(id);
		unique.push(id);
	}

	const known = new Set(unique);
	// dependentsOf[dep] — nodes that depend on `dep` (reverse edges), without dupes.
	const dependentsOf = new Map<N, N[]>();
	for (const id of unique) dependentsOf.set(id, []);
	for (const id of unique) {
		const deps = importsOf(id);
		if (!deps) continue;
		for (const dep of deps) {
			if (!known.has(dep)) continue;
			const bucket = dependentsOf.get(dep);
			if (bucket && !bucket.includes(id)) bucket.push(id);
		}
	}

	// In-degree of each node: how many of its dependencies are given.
	const indegree = new Map<N, number>();
	for (const id of unique) {
		let count = 0;
		const deps = importsOf(id);
		if (deps) for (const dep of deps) if (known.has(dep)) count += 1;
		indegree.set(id, count);
	}

	const byId = (left: N, right: N): number => (left === right ? 0 : String(left) < String(right) ? -1 : 1);
	const ordered: N[] = [];
	const emitted = new Set<N>();
	const ready = unique.filter((id) => (indegree.get(id) ?? 0) === 0).sort(byId);
	while (ready.length > 0) {
		const id = ready.shift()!;
		if (emitted.has(id)) continue;
		emitted.add(id);
		ordered.push(id);
		for (const dependent of dependentsOf.get(id) ?? []) {
			if (emitted.has(dependent)) continue;
			const next = (indegree.get(dependent) ?? 0) - 1;
			indegree.set(dependent, next);
			if (next === 0) ready.push(dependent);
		}
		ready.sort(byId);
	}

	// Cycle: nodes Kahn never reached are added in increasing id order — a
	// deterministic break at the smallest id of the cycle.
	if (ordered.length !== unique.length) {
		for (const id of unique.filter((id) => !emitted.has(id)).sort(byId)) ordered.push(id);
	}

	const batches: (readonly N[])[] = [];
	for (let start = 0; start < ordered.length; start += batchSize) {
		batches.push(ordered.slice(start, start + batchSize));
	}

	return batches;
}
