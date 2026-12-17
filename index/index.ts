// The single entry of `@md-code/utils/index`: the sqlite connection every caller
// would otherwise retype, and the repository that stores a graph in it. Which
// shape a file has outside those two tables is the caller's DDL.
export {
	closeQuiet,
	databaseExists,
	ensureSchema,
	insertMany,
	openSqlite,
	satisfiesMinNode,
	sqliteVersion,
	stmt,
	tx,
	userVersion,
} from "./sqlite";
export type { SchemaOptions, SqliteHandle, SqliteOpenOptions, SqlValue } from "./sqlite";
export { ensureStore, PERSIST_DDL, PERSIST_SCHEMA_VERSION, readEdges, readNodes, readStore, writeStore } from "./persist";
export type { StoreContent, StoredEdge, StoredGraph, StoredNode } from "./persist";
