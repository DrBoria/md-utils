// THE STOPWATCH ITSELF: wrapping one named phase, reading the heap around it, and
// keeping whatever the phase reported through a meter. Nothing is sampled, no hook
// is installed, and when disabled the wrapper is a single call through to the
// function. The table it prints is `renderPhaseTable` from the pure entry.
//
// THE HEAP IS PEAK OF WHAT WAS MEASURED, NOT A REAL PEAK. `global.gc` is not called
// (it is behind a flag, and forcing a collection would change the very numbers being
// measured), so a phase reports the larger of `heapUsed` at its start and at its end
// — the honest description of the two points it knows.
//
// DISABLED IS THE DEFAULT: a caller turns it on through `enabled` (a rule passes its
// own `profile` option), and everything a disabled profiler answers is empty rather
// than absent, so a caller never branches on `enabled` twice.
import { DEFAULTS } from "./config/defaults";
import { renderTable } from "./table";
import type { Meter, PhaseRow, Profiler, ProfilerOptions, ProfilerTableOptions } from "./types";

/** A meter that counts nothing, for the disabled path. */
const noopMeter: Meter = {
	files: () => {},
	mbRead: () => {},
	rows: () => {},
};

/** A profiler; disabled unless asked for, and then it stores nothing. */
export function createProfiler(options: ProfilerOptions = {}): Profiler {
	const enabled = options.enabled === true;
	const phases: PhaseRow[] = [];
	const heapMb = (): number => process.memoryUsage().heapUsed / DEFAULTS.bytesPerMb;

	return {
		get enabled(): boolean {
			return enabled;
		},

		phase<T>(name: string, fn: (meter: Meter) => T): T {
			if (!enabled) return fn(noopMeter);
			const heapStart = heapMb();
			const started = performance.now();
			// The row is the accumulator: the meter writes into it and the finally block
			// completes it, so nothing has to be copied on the way out.
			const row: PhaseRow = { name, files: 0, mbRead: 0, ms: 0, heapPeakMb: 0, rows: 0 };
			const meter: Meter = {
				files(n: number): void {
					row.files += n;
				},
				mbRead(n: number): void {
					row.mbRead += n;
				},
				rows(n: number): void {
					row.rows += n;
				},
			};
			try {
				return fn(meter);
			} finally {
				// A failed phase is still a phase that spent time: record it, then let
				// the error through.
				row.ms = performance.now() - started;
				row.heapPeakMb = Math.max(heapStart, heapMb());
				phases.push(row);
			}
		},

		record(row: Omit<PhaseRow, "heapPeakMb"> & { heapPeakMb?: number }): void {
			if (!enabled) return;
			phases.push({ ...row, heapPeakMb: row.heapPeakMb ?? heapMb() });
		},

		rows(): PhaseRow[] {
			return enabled ? phases.map((row) => ({ ...row })) : [];
		},

		render(options: ProfilerTableOptions): string {
			return enabled ? renderTable(phases, options) : "";
		},
	};
}
