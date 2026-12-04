/**
 * The numbers the sqlite layer is opened and written with, in one place: how long
 * a locked database waits, and how many rows one prepared-statement insert takes
 * before the transaction commits.
 */
const DEFAULTS = {
	busyTimeoutMs: 5000,
	insertChunk: 500,
} as const;

export { DEFAULTS };
