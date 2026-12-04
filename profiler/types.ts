// THE SHAPES OF A PHASE TABLE: what a meter counts, what a finished phase reports,
// the options a profiler is created with, and the words its table is printed with.
// Nothing here reads a clock or the heap.

/** What a phase reports while it runs; the numbers accumulate. */
export type Meter = {
	// Files handled so far; `+= n`.
	files(n: number): void;
	// Megabytes read so far; `+= n`.
	mbRead(n: number): void;
	// Rows written or scanned so far; `+= n`.
	rows(n: number): void;
};

/** One finished phase, as `rows()` and `render()` report it. */
export type PhaseRow = {
	name: string;
	files: number;
	mbRead: number;
	ms: number;
	heapPeakMb: number;
	rows: number;
};

/** The profiler a caller holds for the length of one run. */
export type Profiler = {
	readonly enabled: boolean;
	// Run `fn`, timing it and handing it a meter; the result is passed through.
	phase<T>(name: string, fn: (meter: Meter) => T): T;
	// Add a row a caller measured itself — an asynchronous phase, whose wrapper
	// cannot see the end of the work. The heap peak defaults to the current heap.
	record(row: Omit<PhaseRow, "heapPeakMb"> & { heapPeakMb?: number }): void;
	// Finished phases in call order; empty when disabled.
	rows(): PhaseRow[];
	// The table as text, with the caller's own headings, alignment and total label;
	// empty string when disabled.
	render(options: ProfilerTableOptions): string;
};

/** How a profiler is created. */
export type ProfilerOptions = {
	// `true` — collect the phase rows; absent — disabled.
	enabled?: boolean;
};

/** How the table is spelled: the headings, their alignment and the total's label. */
export type ProfilerTableOptions = {
	headers: readonly string[];
	align: readonly ("left" | "right")[];
	totalLabel: string;
};
