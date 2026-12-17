// A GENERIC GRAPH — an Identity Map of nodes by id. It knows nothing about
// imports, paths or files: a node is an id, a type and whatever the caller puts
// beside them, and an edge joins two ids the caller already added. Grouping and
// the leaf-first level are read from the edges alone, so the same graph serves
// any corpus whose nodes are joined.
import { createUnionFind } from "./algos/union-find";

/** The least a node must be: an id to find it by and a type to list it under. */
export type GraphNode = { readonly id: string; readonly type: string };

/** Which side of a node a neighbour is looked for on. */
export type Direction = "out" | "in" | "both";

/** The graph itself: the nodes, both directions of the edges, and the type index. */
export interface Graph<TNode extends GraphNode = GraphNode> {
	readonly nodes: Map<string, TNode>;
	readonly outEdges: Map<string, Set<string>>;
	readonly inEdges: Map<string, Set<string>>;
	readonly byType: Map<string, Set<string>>;
	/** Add a node, or replace the one already held under its id. */
	addNode(node: TNode): void;
	/** Join two known ids; `false` when either end is not a node of this graph. */
	addEdge(from: string, to: string): boolean;
	getById(id: string): TNode | undefined;
	findByType(type: string): TNode[];
	neighbors(id: string, direction: Direction): TNode[];
	/** Every node reached from `start` within `maxDepth` steps that satisfies `predicate`, breadth-first. */
	bfs(start: string, maxDepth: number, predicate: (node: TNode) => boolean): TNode[];
}

/** One island: the nodes joined to each other, and the smallest id among them. */
export type Island<TNode extends GraphNode = GraphNode> = { readonly id: string; readonly nodes: readonly TNode[] };

/** What grouping answers: the islands and the leaf-first level of every node. */
export type Islands<TNode extends GraphNode = GraphNode> = {
	readonly groups: readonly Island<TNode>[];
	readonly levels: ReadonlyMap<string, number>;
};

const byId = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const setFor = <T>(map: Map<string, Set<T>>, id: string): Set<T> => {
	const existing = map.get(id);
	if (existing !== undefined) return existing;
	const created = new Set<T>();
	map.set(id, created);

	return created;
};

/** One empty graph. Nodes are added first; an edge to an id that is not a node is refused. */
export const createGraph = <TNode extends GraphNode = GraphNode>(): Graph<TNode> => {
	const nodes = new Map<string, TNode>();
	const outEdges = new Map<string, Set<string>>();
	const inEdges = new Map<string, Set<string>>();
	const byType = new Map<string, Set<string>>();

	const addNode = (node: TNode): void => {
		const previous = nodes.get(node.id);
		if (previous !== undefined && previous.type !== node.type) byType.get(previous.type)?.delete(node.id);
		nodes.set(node.id, node);
		setFor(byType, node.type).add(node.id);
		if (!outEdges.has(node.id)) outEdges.set(node.id, new Set<string>());
		if (!inEdges.has(node.id)) inEdges.set(node.id, new Set<string>());
	};

	const addEdge = (from: string, to: string): boolean => {
		if (!nodes.has(from) || !nodes.has(to)) return false;
		setFor(outEdges, from).add(to);
		setFor(inEdges, to).add(from);

		return true;
	};

	const getById = (id: string): TNode | undefined => nodes.get(id);

	const findByType = (type: string): TNode[] =>
		Array.from(byType.get(type) ?? [])
			.sort(byId)
			.map((id) => nodes.get(id))
			.filter((node): node is TNode => node !== undefined);

	const neighbors = (id: string, direction: Direction): TNode[] => {
		const ids = new Set<string>();
		if (direction === "out" || direction === "both") for (const next of Array.from(outEdges.get(id) ?? [])) ids.add(next);
		if (direction === "in" || direction === "both") for (const next of Array.from(inEdges.get(id) ?? [])) ids.add(next);

		return Array.from(ids)
			.sort(byId)
			.map((next) => nodes.get(next))
			.filter((node): node is TNode => node !== undefined);
	};

	const bfs = (start: string, maxDepth: number, predicate: (node: TNode) => boolean): TNode[] => {
		const first = nodes.get(start);
		if (first === undefined || maxDepth < 0) return [];
		const seen = new Set<string>([start]);
		const queue: { node: TNode; depth: number }[] = [{ node: first, depth: 0 }];
		const found: TNode[] = [];
		let head = 0;
		while (head < queue.length) {
			const current = queue[head];
			head += 1;
			if (predicate(current.node)) found.push(current.node);
			if (current.depth >= maxDepth) continue;
			for (const id of Array.from(outEdges.get(current.node.id) ?? []).sort(byId)) {
				const node = nodes.get(id);
				if (node === undefined || seen.has(id)) continue;
				seen.add(id);
				queue.push({ node, depth: current.depth + 1 });
			}
		}

		return found;
	};

	return { nodes, outEdges, inEdges, byType, addNode, addEdge, getById, findByType, neighbors, bfs };
};

/** Whether a node still has an outgoing edge to a node not yet placed. */
const hasUnplacedDependency = <TNode extends GraphNode>(graph: Graph<TNode>, id: string, remaining: ReadonlySet<string>): boolean => {
	for (const next of Array.from(graph.outEdges.get(id) ?? [])) if (remaining.has(next)) return true;

	return false;
};

/**
 * The leaf-first level of every node: 0 for a node with no outgoing edge inside
 * the graph, `1 + the deepest node it points to` above it. An edge to an id that
 * is not a node is not part of the graph and does not decide a level. A group
 * stuck in a cycle has no leaf, so it is entered at its smallest id.
 */
const levelsOf = <TNode extends GraphNode>(graph: Graph<TNode>): Map<string, number> => {
	const remaining = new Set(graph.nodes.keys());
	const levels = new Map<string, number>();
	while (remaining.size > 0) {
		const ready = Array.from(remaining)
			.filter((id) => !hasUnplacedDependency(graph, id, remaining))
			.sort(byId);
		const batch = ready.length > 0 ? ready : [Array.from(remaining).sort(byId)[0]];
		for (const id of batch) {
			let level = 0;
			for (const next of Array.from(graph.outEdges.get(id) ?? [])) {
				const nextLevel = levels.get(next);
				if (nextLevel !== undefined) level = Math.max(level, nextLevel + 1);
			}
			levels.set(id, level);
			remaining.delete(id);
		}
	}

	return levels;
};

/**
 * The islands of a graph and every node's leaf-first level. A group is every
 * node joined to another through edges the graph actually holds; an edge to an
 * id outside the graph is not one of them, so separate chains stay separate.
 * Nodes and groups come out in a stable order, and a node with no edge is an
 * island of its own.
 */
export const islandsOf = <TNode extends GraphNode>(graph: Graph<TNode>): Islands<TNode> => {
	const ids = Array.from(graph.nodes.keys()).sort(byId);
	const index = new Map<string, number>(ids.map((id, position): [string, number] => [id, position]));
	const classes = createUnionFind(ids.length);
	for (const [from, targets] of Array.from(graph.outEdges.entries())) {
		const left = index.get(from);
		if (left === undefined) continue;
		for (const to of Array.from(targets)) {
			const right = index.get(to);
			if (right !== undefined) classes.union(left, right);
		}
	}

	const groups = classes.groups().map((members): Island<TNode> => {
		const nodes = members
			.map((position) => graph.nodes.get(ids[position]))
			.filter((node): node is TNode => node !== undefined);

		return { id: ids[members[0]], nodes };
	});

	return { groups, levels: levelsOf(graph) };
};
