// ── EQUIVALENCE CLASSES OVER MATCHED PAIRS ──────────────────────────────────
//
// A caller holding "this record matched that record" pairs wants the transitive
// classes they form: one class per connected component of the pair graph, each
// anchored at its smallest record id. A record pair is an undirected edge; a
// self-edge adds nothing. The listing is deterministic: members ascending,
// classes ordered by their anchor, so the same pairs in any order yield the same
// answer.
//
// No vocabulary of a corpus lives here. The ids are dense integers, the caller
// decides what a pair means; the module only builds the classes.

import { createUnionFind } from "./union-find";

/** One matched pair of records: the two ends of an undirected edge. */
export interface MatchedPair {
	readonly a: number;
	readonly b: number;
}

/** One equivalence class: its smallest id and every member, ascending. */
export interface EquivalenceClass {
	/** The smallest record id of the class — the class's anchor. */
	readonly anchor: number;
	/** Every member of the class, anchor first, ascending. */
	readonly members: readonly number[];
}

/**
 * The equivalence classes of a list of matched pairs. Every pair joins its two
 * ids into one class (`union(a, b)`); a self-pair (a === b) joins nothing. A
 * class needs at least two distinct members, so a record that appears in no
 * pair is in no class. Members are ascending and classes are ordered by their
 * anchor.
 */
const classesOf = (pairs: readonly MatchedPair[]): readonly EquivalenceClass[] => {
	const ids = new Set<number>();
	for (const pair of pairs) {
		if (pair.a === pair.b) continue;
		ids.add(pair.a);
		ids.add(pair.b);
	}
	if (ids.size === 0) return [];

	const sorted = Array.from(ids).sort((left, right) => left - right);
	const indexOf = new Map<number, number>();
	for (let index = 0; index < sorted.length; index += 1) indexOf.set(sorted[index] ?? 0, index);

	const unionFind = createUnionFind(sorted.length);
	for (const pair of pairs) {
		if (pair.a === pair.b) continue;
		unionFind.union(indexOf.get(pair.a) ?? 0, indexOf.get(pair.b) ?? 0);
	}

	const out: EquivalenceClass[] = [];
	for (const group of unionFind.groups()) {
		if (group.length < 2) continue;
		const members = group.map((index) => sorted[index] ?? 0);
		out.push({ anchor: members[0] ?? 0, members });
	}
	out.sort((left, right) => left.anchor - right.anchor);

	return out;
};

export { classesOf };
