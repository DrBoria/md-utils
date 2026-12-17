// AN IDENTITY MAP OVER MEMORY. The caller hands over either a graph (a graph
// cache) or a table of key → rows; the cache keeps that one object for the run
// and answers lookups against it. It opens no connection, reads no file and
// copies nothing: the caller owns the object, the cache owns only the answers.
import type { Graph, GraphNode } from "../graph";

/** A graph held for the run, with the lookups a consumer asks it. */
export interface GraphCache<TNode extends GraphNode = GraphNode> {
	readonly graph: Graph<TNode>;
	getById(id: string): TNode | undefined;
	findByType(type: string): TNode[];
	has(id: string): boolean;
	size(): number;
}

/** A table held for the run: a key and the rows stored under it. */
export interface TableCache<TRow> {
	readonly tables: ReadonlyMap<string, readonly TRow[]>;
	rows(key: string): readonly TRow[];
	has(key: string): boolean;
	keys(): string[];
}

/** A table held for the run with one value per key — a path → value lookup, beside the graph. */
export interface MapCache<TValue> {
	readonly values: ReadonlyMap<string, TValue>;
	get(key: string): TValue | undefined;
	has(key: string): boolean;
	keys(): string[];
}

/** The graph cache: the graph itself, and the three lookups a consumer would otherwise retype. */
export const graphCache = <TNode extends GraphNode>(graph: Graph<TNode>): GraphCache<TNode> => ({
	graph,
	getById: (id) => graph.getById(id),
	findByType: (type) => graph.findByType(type),
	has: (id) => graph.nodes.has(id),
	size: () => graph.nodes.size,
});

/** The table cache: every key the caller supplied, and an empty list for a key that is not one. */
export const tableCache = <TRow>(tables: ReadonlyMap<string, readonly TRow[]>): TableCache<TRow> => ({
	tables,
	rows: (key) => tables.get(key) ?? [],
	has: (key) => tables.has(key),
	keys: () => Array.from(tables.keys()).sort(),
});

/** The map cache: the values the caller supplied, and `undefined` for a key that is not one. */
export const mapCache = <TValue>(values: ReadonlyMap<string, TValue>): MapCache<TValue> => ({
	values,
	get: (key) => values.get(key),
	has: (key) => values.has(key),
	keys: () => Array.from(values.keys()).sort(),
});
