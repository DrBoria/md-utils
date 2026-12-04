/**
 * The numbers the profiler's own formatting needs: the point where a duration is
 * printed in seconds, and how many bytes a megabyte is. The column headings and
 * the total row's label are the caller's words and arrive as arguments.
 */
const DEFAULTS = {
	// Below this many milliseconds a duration is printed in ms, above it in seconds.
	secondsFromMs: 10_000,
	bytesPerMb: 1024 * 1024,
} as const;

export { DEFAULTS };
