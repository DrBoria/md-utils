// ── CONNECTED COMPONENTS OF AN UNDIRECTED GRAPH ─────────────────────────────
//
// Edges are unordered pairs of nodes; a component is every node reachable from
// any other through those edges. Callers decide two things and nothing else:
// the node order a component is listed in, and — when they ask for a hub — how
// two equally connected nodes are told apart.
//
// No vocabulary of a corpus lives here. A caller that wants "files that reach
// each other" or "one group of people per room" passes nodes and edges; the
// module only groups. The listing is deterministic, so an unchanged edge list
// yields the same components whatever order the edges were produced in.

/** One undirected edge: the two nodes it joins. */
export interface Edge<T> {
	readonly a: T;
	readonly b: T;
}

/** How two nodes are ordered; negative when `x` comes first. */
export type NodeOrder<T> = (x: T, y: T) => number;

/** The default order: the nodes' string forms, compared lexicographically. */
const stringOrder = <T>(x: T, y: T): number => String(x).localeCompare(String(y));

/** Every node an edge list mentions, one entry per node (by identity). */
const nodesOf = <T>(edges: readonly Edge<T>[]): Map<T, T[]> => {
	const adjacency = new Map<T, T[]>();
	const touch = (node: T): void => {
		if (!adjacency.has(node)) adjacency.set(node, []);
	};
	for (const { a, b } of edges) {
		touch(a);
		touch(b);
		adjacency.get(a)?.push(b);
		adjacency.get(b)?.push(a);
	}

	return adjacency;
};

/**
 * The connected components of an undirected graph.
 *
 * Each component's members are sorted with `compare` (string order by default),
 * the components themselves are listed largest first and, at equal size, by
 * their first member. A node that appears in no edge is not in the result: it
 * has no component to be part of.
 */
export const componentsOf = <T>(edges: readonly Edge<T>[], compare: NodeOrder<T> = stringOrder): readonly T[][] => {
	const adjacency = nodesOf(edges);
	const seen = new Set<T>();
	const out: T[][] = [];

	for (const start of Array.from(adjacency.keys())) {
		if (seen.has(start)) continue;
		seen.add(start);
		const component: T[] = [];
		const stack: T[] = [start];
		while (stack.length > 0) {
			const at = stack.pop();
			if (at === undefined) continue;
			component.push(at);
			for (const next of adjacency.get(at) ?? []) {
				if (seen.has(next)) continue;
				seen.add(next);
				stack.push(next);
			}
		}
		component.sort(compare);
		out.push(component);
	}

	out.sort((x, y) => y.length - x.length || compare(x[0], y[0]));

	return out;
};

/**
 * The node with the most edges INSIDE `component`, ties broken by `tieBreak`
 * (the smaller side wins). Edges that leave the component are ignored.
 *
 * This is the anchor a caller shows first: the best-connected node of a group.
 * Throws for an empty component — there is no node to answer with.
 */
export const hubOf = <T>(
	component: readonly T[],
	edgesInside: readonly Edge<T>[],
	tieBreak: NodeOrder<T>,
): T => {
	const first: T | undefined = component[0];
	if (first === undefined) throw new RangeError("hubOf: the component is empty");

	const inside = new Set<T>(component);
	const degree = new Map<T, number>();
	for (const node of component) degree.set(node, 0);

	for (const { a, b } of edgesInside) {
		if (!inside.has(a) || !inside.has(b)) continue;
		degree.set(a, (degree.get(a) ?? 0) + 1);
		degree.set(b, (degree.get(b) ?? 0) + 1);
	}

	let hub: T = first;
	let best = degree.get(hub) ?? 0;
	for (const node of component) {
		const count = degree.get(node) ?? 0;
		if (count > best || (count === best && tieBreak(node, hub) < 0)) {
			hub = node;
			best = count;
		}
	}

	return hub;
};

// ── GROUPS FROM WEIGHTED PAIRS ──────────────────────────────────────────────
//
// A caller holding "these two coincide, with this weight" pairs wants the
// groups they form: one group per connected component, each big enough to
// matter, each shown against one member. That rule is the same everywhere, so
// it lives here; the only thing a caller decides is how few members is too few.

/** One edge as the grouping reads it: the two ends and the weight of the edge (0..1). */
export interface PairEdge<T> {
	readonly a: T;
	readonly b: T;
	readonly score: number;
}

/** One group: its members, the member the others are shown against, and the edges inside it. */
export interface MemberGroup<T> {
	readonly anchor: T;
	readonly members: readonly T[];
	readonly edges: readonly PairEdge<T>[];
}

/**
 * The groups an edge list forms: one per connected component of the undirected
 * graph, keeping only the components with at least `minMembers` members (never
 * fewer than two). Self-edges are ignored; a node in no edge is in no group.
 *
 * Each group lists its members in `compare` order, its own edges in input
 * order, and as anchor the `hubOf` pick — the most connected member, the
 * smaller one on a tie. Groups come largest first, then by anchor, so the same
 * edges in any order yield the same answer.
 */
export const groupsOf = <T>(
	edges: readonly PairEdge<T>[],
	minMembers: number,
	compare: NodeOrder<T> = stringOrder,
): readonly MemberGroup<T>[] => {
	const floor = Math.max(minMembers, 2);
	const joined = edges.filter(({ a, b }) => compare(a, b) !== 0);
	const groups: MemberGroup<T>[] = [];

	for (const members of componentsOf(joined, compare)) {
		if (members.length < floor) continue;
		const present = new Set<T>(members);
		const inside = joined.filter(({ a, b }) => present.has(a) && present.has(b));
		groups.push({ anchor: hubOf(members, inside, compare), members, edges: inside });
	}

	return groups.sort((x, y) => y.members.length - x.members.length || compare(x.anchor, y.anchor));
};
