// WHAT A LONG RUN IS ALLOWED TO HOLD: the heap it was given, how much of that it has
// spent, and the one line a flush leaves behind.
//
// A tool that reads a repository in pieces has a second limit besides its own chunk
// size — the heap Node was started with. Under `--max-old-space-size=1024` a run that
// reaches 80 % of that number is a run about to die with nothing saved, so it settles
// what it has and goes on with less. This module is the arithmetic and the sentence:
// it does not flush, does not drop anything, and knows no tool, no repository and no
// index of its own.
//
// ONE LINE ON STDERR, NEVER A FILE: a flush is a fact about a run, not a verdict about
// code, so it goes where the progress lines go — the report belongs to the findings.
// The same (phase, file) is reported once, so a flush inside a loop does not turn a
// slow run into a wall of identical lines (`reportMemory`, THE SINK).

import { getHeapStatistics } from "node:v8";

const BYTES_PER_MB = 1024 * 1024;
/** Where a run stops reading and settles what it holds: 80 % of its budget. */
const NEAR_LIMIT = 0.8;

/** The two numbers every question here is about, in MB. */
type HeapNumbers = { usedMb: number; limitMb: number };

/** The heap Node was started with, in MB — `--max-old-space-size` decides it. */
const heapLimitMb = (): number => Math.round(getHeapStatistics().heap_size_limit / BYTES_PER_MB);

/** How much of it this process has spent right now, in MB. */
const heapUsedMb = (): number => Math.round(process.memoryUsage().heapUsed / BYTES_PER_MB);

/**
 * The budget a run measures itself against: the caller's own number when it has one
 * (`memoryBudget` in a config), the heap Node was given otherwise. A budget that is
 * zero, negative or not a number is no budget at all — the heap's own number answers
 * instead, which is the only one the process really has.
 */
const heapBudget = (optionMb?: number | null): number => {
	const option = optionMb ?? 0;

	return Number.isFinite(option) && option > 0 ? Math.round(option) : heapLimitMb();
};

/** How much of the budget is spent, 0..1. A budget that is no number spends nothing. */
const usedFraction = (numbers: HeapNumbers): number => (numbers.limitMb > 0 ? numbers.usedMb / numbers.limitMb : 0);

/**
 * Whether a run is close enough to its budget to settle what it holds and carry on
 * with less. Strictly above the factor: at exactly 80 % nothing is flushed.
 */
const nearLimit = (numbers: HeapNumbers, factor: number = NEAR_LIMIT): boolean =>
	usedFraction(numbers) > factor;

/** One flush, as the caller knows it: where the run was and what it had done. */
type MemoryReport = HeapNumbers & {
	// The word the line starts with — a tool's own name for itself (`index`).
	tool: string;
	// Where the run was: `index`, `scan`, a reader's own word for its pass.
	phase: string;
	// The file it stopped on, repo-relative or absolute: printed as given.
	file?: string | null;
	// What the run had counted so far, printed as `key=value` pairs.
	counts?: Readonly<Record<string, number>> | null;
};

/** Where a line goes, and which (phase, file) pairs have already been said. */
type MemorySink = { write(text: string): void; seen: Set<string> };

/** The sentence a flush leaves: one line, no file, the counts at the end. */
const memoryLine = (report: MemoryReport): string => {
	const where = report.file ? `(${report.phase}, ${report.file})` : `(${report.phase})`;
	const counts = Object.entries(report.counts ?? {}).map(([key, value]) => `${key}=${value}`);
	const tail = counts.length ? ` ${counts.join(" ")}` : "";

	return `${report.tool}: flushed at ${report.usedMb} MB of ${report.limitMb} ${where}${tail}\n`;
};

/** A sink over `write`, with the pairs it has already reported. */
const memorySink = (write: (text: string) => void = (text): void => void process.stderr.write(text)): MemorySink => ({
	write,
	seen: new Set<string>(),
});

// The process's own sink: one per module instance, so the dedupe holds across the
// calls of a run that never passes one in.
const STDERR = memorySink();

/**
 * Report one flush on stderr, once per (phase, file). Returns the line written, or
 * null when this pair was already said — the caller can then say nothing at all
 * rather than repeating itself in its own words.
 */
const reportMemory = (report: MemoryReport, sink: MemorySink = STDERR): string | null => {
	const key = `${report.phase}\u0000${report.file ?? ""}`;
	if (sink.seen.has(key)) return null;
	sink.seen.add(key);
	const line = memoryLine(report);
	sink.write(line);

	return line;
};

export {
	NEAR_LIMIT,
	heapBudget,
	heapLimitMb,
	heapUsedMb,
	usedFraction,
	nearLimit,
	memoryLine,
	memorySink,
	reportMemory,
};
export type { HeapNumbers, MemoryReport, MemorySink };
