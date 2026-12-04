/**
 * The technical defaults of the heap arithmetic: how many bytes a megabyte is.
 * The budget a run measures itself against and every threshold are the caller's
 * policy and arrive as arguments.
 */
const DEFAULTS = {
	bytesPerMb: 1024 * 1024,
} as const;

export { DEFAULTS };
