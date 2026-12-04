// WHERE THE MILLISECONDS WENT, AS A TABLE: the pure half of the profiler. A
// phase is one named piece of work — read the tree, parse, write — and this
// module turns the finished rows into the text a run prints. Nothing here reads
// the clock or the heap.
//
// THE COLUMNS ARE THE CALLER'S WORDS. How a table names its columns, how it
// aligns them and what it calls the total row are arguments; this module has no
// neutral set of its own to fall back on.
import { DEFAULTS } from "./config/defaults";
import type { PhaseRow, ProfilerTableOptions } from "./types";

/** `1234567` → `1 234 567`; the rounded integer, grouped in triples from the right. */
const grouped = (value: number): string => {
	const text = String(Math.round(value));
	const sign = text.startsWith("-") ? "-" : "";
	const digits = sign === "" ? text : text.slice(1);
	let out = "";
	for (let index = 0; index < digits.length; index += 1) {
		if (index > 0 && (digits.length - index) % 3 === 0) out += " ";
		out += digits[index];
	}

	return sign + out;
};

/** Milliseconds under ten seconds, seconds above it: `123 ms`, `1 234 ms`, `12.3 s`. */
const duration = (ms: number): string =>
	ms < DEFAULTS.secondsFromMs ? `${grouped(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;

/** Right-align every column but the name, which reads left to right. */
const padded = (text: string, width: number, align: "left" | "right"): string =>
	align === "right" ? text.padStart(width) : text.padEnd(width);

const cellsOf = (row: PhaseRow): string[] => [
	row.name,
	grouped(row.files),
	grouped(row.mbRead),
	duration(row.ms),
	row.heapPeakMb.toFixed(1),
	grouped(row.rows),
];

/** The total row: the sum of every column, the peak of the heap. */
const totalOf = (phases: readonly PhaseRow[], label: string): PhaseRow => {
	const total: PhaseRow = { name: label, files: 0, mbRead: 0, ms: 0, heapPeakMb: 0, rows: 0 };
	for (const phase of phases) {
		total.files += phase.files;
		total.mbRead += phase.mbRead;
		total.ms += phase.ms;
		total.rows += phase.rows;
		total.heapPeakMb = Math.max(total.heapPeakMb, phase.heapPeakMb);
	}

	return total;
};

/**
 * The table: a header, one line per phase, and a total line. The headings, their
 * alignment and the total row's label are all required — a caller that prints a
 * table owns every word in it. A heading beyond the six columns this module knows
 * is printed empty rather than throwing.
 */
export function renderTable(phases: readonly PhaseRow[], options: ProfilerTableOptions): string {
	const { headers, align, totalLabel } = options;
	const body = [...phases, totalOf(phases, totalLabel)].map(cellsOf);
	const widths = headers.map((header, column) => Math.max(header.length, ...body.map((row) => (row[column] ?? "").length)));
	const line = (row: readonly string[]): string =>
		headers.map((_header, column) => padded(row[column] ?? "", widths[column], align[column] ?? "left")).join("  ");

	return [line(headers), ...body.map(line)].join("\n");
}
