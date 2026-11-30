import { afterEach, describe, expect, it, vi } from "vitest";

import {
	NEAR_LIMIT,
	heapBudget,
	heapLimitMb,
	heapUsedMb,
	memoryLine,
	memorySink,
	nearLimit,
	reportMemory,
	usedFraction,
} from "../node/memory";

// A RUN HAS TWO LIMITS: the chunk it may read, and the heap it was given. This is
// the second one, and the one line a run prints when it reaches it. The numbers are
// fake on purpose — the arithmetic and the sentence are what can be wrong, and a test
// that waited for a real 4 GB heap to fill would measure this machine, not the code.

const fake = (usedMb: number, limitMb: number): { usedMb: number; limitMb: number } => ({ usedMb, limitMb });

afterEach(() => {
	vi.restoreAllMocks();
});

describe("the heap a run measures itself against", () => {
	it("reads the heap Node was started with, in whole megabytes", () => {
		const limit = heapLimitMb();

		// Under `--max-old-space-size=1024` this is 1024 ± rounding; the point is that
		// it is a positive number of MB and not bytes.
		expect(Number.isInteger(limit)).toBe(true);
		expect(limit).toBeGreaterThan(16);
		expect(Number.isInteger(heapUsedMb())).toBe(true);
	});

	it("prefers the caller's budget and falls back to the heap's own number", () => {
		expect(heapBudget(256)).toBe(256);
		expect(heapBudget(0)).toBe(heapLimitMb());
		expect(heapBudget(-4)).toBe(heapLimitMb());
		expect(heapBudget(Number.NaN)).toBe(heapLimitMb());
		expect(heapBudget()).toBe(heapLimitMb());
		expect(heapBudget(null)).toBe(heapLimitMb());
	});
});

describe("being near the limit", () => {
	it("is 80 % of the budget, strictly above it", () => {
		expect(NEAR_LIMIT).toBe(0.8);
		expect(nearLimit(fake(799, 1000))).toBe(false);
		// Exactly at the line, nothing is flushed: the run still has room.
		expect(nearLimit(fake(800, 1000))).toBe(false);
		expect(nearLimit(fake(801, 1000))).toBe(true);
	});

	it("takes the factor from the caller", () => {
		expect(nearLimit(fake(600, 1000), 0.5)).toBe(true);
		expect(nearLimit(fake(400, 1000), 0.5)).toBe(false);
	});

	it("spends nothing when the budget is not a number", () => {
		expect(usedFraction(fake(500, 0))).toBe(0);
		expect(nearLimit(fake(500, 0))).toBe(false);
		expect(usedFraction(fake(250, 1000))).toBe(0.25);
	});
});

describe("the line a flush leaves", () => {
	const report = { tool: "index", phase: "index", file: "src/a.ts", usedMb: 412, limitMb: 512 };

	it("names the heap, the phase and the file — one line, ending in a newline", () => {
		expect(memoryLine(report)).toBe("index: flushed at 412 MB of 512 (index, src/a.ts)\n");
	});

	it("appends the counts the caller has", () => {
		expect(memoryLine({ ...report, counts: { read: 1200, total: 9400 } })).toBe(
			"index: flushed at 412 MB of 512 (index, src/a.ts) read=1200 total=9400\n",
		);
	});

	it("says the phase alone when there is no file", () => {
		expect(memoryLine({ ...report, file: null })).toBe("index: flushed at 412 MB of 512 (index)\n");
	});
});

describe("reporting a flush", () => {
	it("writes the line to the sink it is given, and says which line that was", () => {
		const written: string[] = [];
		const sink = memorySink((text) => written.push(text));
		const line = reportMemory({ tool: "index", phase: "scan", file: "src/b.ts", usedMb: 500, limitMb: 512 }, sink);

		expect(written).toEqual([line]);
		expect(line).toContain("(scan, src/b.ts)");
	});

	it("says one (phase, file) once — a flush inside a loop is not a wall of lines", () => {
		const written: string[] = [];
		const sink = memorySink((text) => written.push(text));
		const report = { tool: "index", phase: "index", file: "src/a.ts", usedMb: 500, limitMb: 512 };

		expect(reportMemory(report, sink)).not.toBeNull();
		expect(reportMemory(report, sink)).toBeNull();
		// Another file in the same phase is another line: that is where the run was.
		expect(reportMemory({ ...report, file: "src/c.ts" }, sink)).not.toBeNull();
		expect(written).toHaveLength(2);
	});

	it("writes to stderr by default, and never to a file", () => {
		const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		const line = reportMemory({ tool: "index", phase: "index", file: "src/default.ts", usedMb: 9, limitMb: 10 });

		expect(spy).toHaveBeenCalledWith(line);
	});
});
