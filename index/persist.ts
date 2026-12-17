// A REPOSITORY OVER THE CALLER'S SQLITE FILE. Two tables — one row per node (id,
// type, props) and one row per edge (from, to, kind) — with the indexes a lookup
// by type or by either end needs. The caller hands over an open connection and
// the data: a graph or a plain node list. Where the file lives is the caller's
// decision, never this module's.
import type { DatabaseSync } from "node:sqlite";

import { ensureSchema, stmt, tx } from "./sqlite";

/** One node as it goes to storage: the props are kept as JSON, beside the two keys every node has. */
export type StoredNode = {
	id: string;
	type: string;
	props?: Readonly<Record<string, unknown>>;
};

/** One edge as it goes to storage: the two ends and a kind the caller decides on. */
export type StoredEdge = {
	from: string;
	to: string;
	kind?: string;
};

/** A graph as it goes to storage; `edges` may be left out for a graph of nodes only. */
export type StoredGraph = {
	nodes: readonly StoredNode[];
	edges?: readonly StoredEdge[];
};

/** What a caller may hand over: a graph, or a plain list of nodes. */
export type StoreContent = StoredGraph | readonly StoredNode[];

/** The shape of the repository's schema; bump it when a column changes, not when a row does. */
export const PERSIST_SCHEMA_VERSION = 1;

/** The two tables and their indexes. Idempotent, content-free, no domain word. */
export const PERSIST_DDL = `
CREATE TABLE IF NOT EXISTS nodes (
	id TEXT PRIMARY KEY,
	type TEXT NOT NULL,
	props TEXT
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS edges (
	from_id TEXT NOT NULL,
	to_id TEXT NOT NULL,
	kind TEXT NOT NULL,
	PRIMARY KEY (from_id, to_id, kind)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS nodes_by_type ON nodes (type);
CREATE INDEX IF NOT EXISTS edges_by_source ON edges (from_id);
CREATE INDEX IF NOT EXISTS edges_by_target ON edges (to_id);
`;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** The props as the one JSON column holds them, or `null` when the node has none. */
const serializeProps = (props: Readonly<Record<string, unknown>> | undefined): string | null => (props === undefined ? null : JSON.stringify(props));

/** The props read back from their JSON spelling; unreadable text is no props at all. */
const parseProps = (value: unknown): Readonly<Record<string, unknown>> | undefined => {
	if (typeof value !== "string" || value === "") return undefined;
	try {
		const parsed: unknown = JSON.parse(value);

		return isRecord(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
};

const isNodeList = (content: StoreContent): content is readonly StoredNode[] => Array.isArray(content);

/** A graph and a plain node list are one shape to write: nodes, plus the edges a graph may carry. */
const normalize = (content: StoreContent): { nodes: readonly StoredNode[]; edges: readonly StoredEdge[] } =>
	isNodeList(content) ? { nodes: content, edges: [] } : { nodes: content.nodes, edges: content.edges ?? [] };

/** Make the connection match the repository's shape. Safe on a fresh file and on an unchanged one. */
export const ensureStore = (db: DatabaseSync): void => {
	ensureSchema(db, { version: PERSIST_SCHEMA_VERSION, ddl: PERSIST_DDL });
};

/**
 * Replace the repository's contents with what the caller hands over: a graph or
 * a plain node list, in one transaction, so a failed write leaves the previous
 * contents whole.
 */
export const writeStore = (db: DatabaseSync, content: StoreContent): void => {
	const { nodes, edges } = normalize(content);
	ensureStore(db);
	tx(db, () => {
		db.exec("DELETE FROM edges");
		db.exec("DELETE FROM nodes");
		const insertNode = stmt(db, "INSERT INTO nodes (id, type, props) VALUES (?, ?, ?)");
		for (const node of nodes) insertNode.run(node.id, node.type, serializeProps(node.props));
		const insertEdge = stmt(db, "INSERT OR IGNORE INTO edges (from_id, to_id, kind) VALUES (?, ?, ?)");
		for (const edge of edges) insertEdge.run(edge.from, edge.to, edge.kind ?? "");
	});
};

/** Every node, by id. */
export const readNodes = (db: DatabaseSync): StoredNode[] =>
	stmt(db, "SELECT id, type, props FROM nodes ORDER BY id")
		.all()
		.map((row): StoredNode => {
			if (!isRecord(row)) throw new Error("nodes: a row is not an object");

			return { id: String(row["id"]), type: String(row["type"]), props: parseProps(row["props"]) };
		});

/** Every edge, by its two ends. */
export const readEdges = (db: DatabaseSync): StoredEdge[] =>
	stmt(db, "SELECT from_id, to_id, kind FROM edges ORDER BY from_id, to_id, kind")
		.all()
		.map((row): StoredEdge => {
			if (!isRecord(row)) throw new Error("edges: a row is not an object");

			return { from: String(row["from_id"]), to: String(row["to_id"]), kind: String(row["kind"]) };
		});

/** The whole repository as one graph. */
export const readStore = (db: DatabaseSync): StoredGraph => ({ nodes: readNodes(db), edges: readEdges(db) });
