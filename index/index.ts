// The single entry of `@md-code/utils/index`: the sqlite connection every caller
// would otherwise retype — open, version gate, schema, transaction, statement
// cache and chunked insert. Which shape a file has is the caller's DDL.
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
