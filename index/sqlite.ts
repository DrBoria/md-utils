// ONE PLACE OPENS `node:sqlite`, AND IT KNOWS NOTHING ABOUT WHOSE TABLES LIVE
// THERE. This module is a connection, three pragmas, a version gate and the four
// pieces of SQL mechanics every caller would otherwise retype: a transaction
// wrapper, a prepared-statement cache, a chunked insert and a quiet close. The
// DDL is the caller's: `ensureSchema` runs the text it is given, so no table name
// is spelled here.
//
// VERSION GATE: `node:sqlite` is unflagged from 22.13.0. A plugin runs under
// whatever Node its host was started with, so a too-old runtime has to fail with
// a sentence an operator can act on — not a module-resolution error.
//
// PRAGMAS, NOT CONSTRUCTOR OPTIONS: `busy_timeout` is settable only through SQL
// on this class, and WAL is a file property, so both are stated here once.
// `synchronous = NORMAL` is the WAL pairing: durable across app crashes, not
// across power loss — the right trade for a rebuildable index. A read-only
// connection only reads the mode back; it never asks SQLite to change the file.
//
// NO IMPORT-TIME SIDE EFFECT: nothing is opened until `openSqlite` is called and
// no `process.versions.node` check runs at import time either.
//
// THE MODULE IS LOADED LAZILY, ON PURPOSE. A static `import` from `node:sqlite`
// is evaluated before this file's first line runs, so on a runtime without the
// module it would fail with a bare resolution error — the version sentence below
// would never be printed, on exactly the Node versions it exists for. The type
// import is erased at build time; `requireNodeSqlite` runs after the gate.
import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType, StatementSync } from "node:sqlite";

import { DEFAULTS } from "./config/defaults";
import { MIN_NODE_VERSION } from "./constants";

/** How a database file is opened. Everything but `file` has a working default. */
export type SqliteOpenOptions = {
	// Absolute path to the database file. Created by the constructor unless readOnly.
	file: string;
	// Open without write access; the file must already exist.
	readOnly?: boolean;
	// How long a locked database waits before SQLITE_BUSY. Default: `DEFAULTS.busyTimeoutMs`.
	busyTimeoutMs?: number;
};

/** One open connection: the driver handle plus its lifetime. */
export type SqliteHandle = {
	db: DatabaseSyncType;
	close(): void;
	readonly file: string;
};

/** The DDL a caller owns: which shape, and the SQL that creates it. */
export type SchemaOptions = {
	// `PRAGMA user_version` this shape is. Bump when the DDL changes.
	version: number;
	// Every statement the shape needs. Run once, inside one transaction, when the
	// file reports version 0; it must therefore be safe to run on a fresh file.
	ddl: string;
};

/** One column value, in the shapes `node:sqlite` binds. */
export type SqlValue = string | number | null | Uint8Array;

/** The part of `node:sqlite` this module uses, as a value. */
type NodeSqliteModule = { DatabaseSync: typeof DatabaseSyncType };

/** `major.minor.patch` as three numbers; `undefined` when it is not that shape. */
const parseVersion = (version: string): [number, number, number] | undefined => {
	const core = version.split("-")[0].split("+")[0];
	const parts = core.split(".");
	if (parts.length < 3) return undefined;
	const numbers = parts.slice(0, 3).map((part) => Number(part));
	const valid = numbers.every((number) => Number.isInteger(number) && number >= 0);

	return valid ? [numbers[0], numbers[1], numbers[2]] : undefined;
};

/**
 * Whether `version` is at least `min` (default `22.13.0`). Semantic-version
 * pre-release and build suffixes are ignored: `26.3.0-nightly` still has the
 * module. A version that is not `major.minor.patch` does not satisfy anything.
 */
export function satisfiesMinNode(version: string, min: string = MIN_NODE_VERSION): boolean {
	const actual = parseVersion(version);
	const required = parseVersion(min);
	if (actual === undefined || required === undefined) return false;
	for (let index = 0; index < 3; index += 1) {
		if (actual[index] !== required[index]) return actual[index] > required[index];
	}

	return true;
}

/** The sentence a too-old runtime gets; pointing the host at a newer Node is the remedy. */
const versionError = (current: string): Error =>
	new Error(
		`node:sqlite requires Node >= ${MIN_NODE_VERSION} (current ${current}); point the host at a newer Node`,
	);

/** Throws unless the running Node has an unflagged `node:sqlite`. */
const assertNodeVersion = (): void => {
	const current = process.versions.node;
	if (!satisfiesMinNode(current)) throw versionError(current);
};

/**
 * `node:sqlite` on demand, called only after `assertNodeVersion`, so a too-old
 * runtime gets the actionable sentence instead of a resolution error. If the
 * runtime claims to be new enough but has no module, the driver's own message
 * is carried along.
 */
const requireNodeSqlite = (): NodeSqliteModule => {
	try {
		return createRequire(import.meta.url)("node:sqlite") as NodeSqliteModule;
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);

		throw new Error("node:sqlite is not available on Node " + process.versions.node + ": " + reason);
	}
};

/** The busy timeout as a non-negative integer milliseconds value. */
const normalizeTimeout = (busyTimeoutMs: number): number => {
	if (!Number.isFinite(busyTimeoutMs) || busyTimeoutMs < 0) return DEFAULTS.busyTimeoutMs;

	return Math.trunc(busyTimeoutMs);
};

/**
 * Open a connection and apply the pragmas. Throws when Node is older than
 * 22.13.0, and — through the driver — when `readOnly` names a missing file,
 * because a read-only connection never creates one.
 */
export function openSqlite(options: SqliteOpenOptions): SqliteHandle {
	const { file, readOnly = false, busyTimeoutMs = DEFAULTS.busyTimeoutMs } = options;
	assertNodeVersion();
	const { DatabaseSync } = requireNodeSqlite();
	const db = new DatabaseSync(file, { readOnly });
	db.exec(`PRAGMA busy_timeout = ${normalizeTimeout(busyTimeoutMs)}`);
	db.exec("PRAGMA foreign_keys = ON");
	// Both kinds of connection ask for WAL: on a file this package created the
	// mode is already WAL, so a read-only connection only reads it back. A
	// foreign file in the rollback journal would refuse the change — that file
	// was not written by this package, and the error names the real problem.
	if (!readOnly) {
		db.exec("PRAGMA journal_mode = WAL");
		db.exec("PRAGMA synchronous = NORMAL");
	}
	let open = true;

	return {
		db,
		file,
		close(): void {
			if (!open) return;
			open = false;
			db.close();
		},
	};
}

/**
 * Whether `file` already exists, answered by the driver: a read-only open
 * succeeds only for a file that is already there, and never creates one. No
 * `node:fs` call is involved, so this is also safe under a lint policy that
 * refuses non-literal file-system paths.
 */
export function databaseExists(file: string): boolean {
	assertNodeVersion();
	const { DatabaseSync } = requireNodeSqlite();
	try {
		const db = new DatabaseSync(file, { readOnly: true });
		db.close();

		return true;
	} catch {
		return false;
	}
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** `PRAGMA user_version`, as a number; 0 for a fresh file. */
export function userVersion(db: DatabaseSyncType): number {
	const row: unknown = db.prepare("PRAGMA user_version").get();
	if (!isRecord(row)) return 0;
	const value = row["user_version"];

	return typeof value === "number" ? value : 0;
}

/**
 * Make the file match the caller's DDL. Version 0 (a fresh or empty file) gets
 * the DDL and the number in one transaction; the same number is a no-op; a
 * higher one is a file written by a newer shape of the caller, and a reader
 * that guessed would silently mis-read columns it does not know, so it refuses
 * with a sentence an operator can act on.
 *
 * There is no migration machinery: a number between 0 and `version` is treated
 * like a fresh file and the DDL is run again — which is why the caller's
 * statements must be idempotent (`IF NOT EXISTS`). A cache is never migrated,
 * only rebuilt; a file this build cannot read is rebuilt by its owner, not
 * read around here.
 */
export function ensureSchema(db: DatabaseSyncType, options: SchemaOptions): void {
	if (!Number.isInteger(options.version) || options.version < 0) {
		throw new RangeError(`schema version must be a non-negative integer, got ${options.version}`);
	}
	const current = userVersion(db);
	if (current === options.version) return;
	if (current > options.version) {
		throw new Error(
			`index was created by a newer version; upgrade @md-code/utils (file has schema ${current}, this build writes ${options.version})`,
		);
	}
	tx(db, () => {
		db.exec(options.ddl);
		db.exec(`PRAGMA user_version = ${options.version}`);
	});
}

// Which connections are inside a `tx` right now. A nested call is not a new
// transaction: SQLite has no nested BEGIN, and a caller composing two helpers
// that each want atomicity means "these writes land together", not "commit
// halfway".
const IN_TRANSACTION = new WeakSet<DatabaseSyncType>();

/**
 * Run `fn` inside `BEGIN IMMEDIATE` … `COMMIT`, or roll back and rethrow. A
 * call made while this connection already has a transaction open runs inline —
 * the outermost `tx` owns the commit. `fn` must be synchronous: the commit
 * happens when it returns.
 */
export function tx<T>(db: DatabaseSyncType, fn: () => T): T {
	if (IN_TRANSACTION.has(db)) return fn();
	db.exec("BEGIN IMMEDIATE");
	IN_TRANSACTION.add(db);
	try {
		const result = fn();
		db.exec("COMMIT");

		return result;
	} catch (error) {
		try {
			db.exec("ROLLBACK");
		} catch {
			// SQLite may already have ended the transaction (a constraint that
			// aborts it). The original error is the one worth reporting.
		}
		throw error;
	} finally {
		IN_TRANSACTION.delete(db);
	}
}

// One prepared statement per (connection, SQL). Preparing is parsing and
// planning; a build that inserts a row per file would pay it for every row
// otherwise. The cache dies with the connection, since the WeakMap is keyed by
// the handle and a closed handle stops holding its statements alive.
const STATEMENTS = new WeakMap<DatabaseSyncType, Map<string, StatementSync>>();

/** The prepared statement for `sql` on this connection, prepared at most once. */
export function stmt(db: DatabaseSyncType, sql: string): StatementSync {
	let cache = STATEMENTS.get(db);
	if (cache === undefined) {
		cache = new Map<string, StatementSync>();
		STATEMENTS.set(db, cache);
	}
	const existing = cache.get(sql);
	if (existing !== undefined) return existing;
	const prepared = db.prepare(sql);
	cache.set(sql, prepared);

	return prepared;
}

/**
 * Insert `rows` with one prepared statement, in chunks of `chunk` rows, all in
 * one transaction: a killed run leaves either every row or none, never half an
 * insert. Returns how many rows were written.
 */
export function insertMany(
	db: DatabaseSyncType,
	sql: string,
	rows: readonly (string | number | null | Uint8Array)[][],
	chunk: number = DEFAULTS.insertChunk,
): number {
	if (!Number.isInteger(chunk) || chunk < 1) {
		throw new RangeError(`insert chunk must be an integer of at least 1, got ${chunk}`);
	}
	if (rows.length === 0) return 0;
	const insert = stmt(db, sql);
	let written = 0;
	tx(db, () => {
		for (let from = 0; from < rows.length; from += chunk) {
			for (const row of rows.slice(from, from + chunk)) {
				insert.run(...row);
				written += 1;
			}
		}
	});

	return written;
}

/** Close a handle, swallowing the failure: a broken close must not mask the error that broke it. */
export function closeQuiet(handle: SqliteHandle | null | undefined): void {
	try {
		handle?.close();
	} catch {
		// A connection that cannot close is already unusable; the caller's own error is louder.
	}
}

/** The SQLite library version behind the connection (`sqlite_version()`). */
export function sqliteVersion(db: DatabaseSyncType): string {
	const row: unknown = db.prepare("SELECT sqlite_version() AS version").get();
	if (!isRecord(row) || typeof row["version"] !== "string") throw new Error("sqlite: sqlite_version() returned no row");

	return row["version"];
}
