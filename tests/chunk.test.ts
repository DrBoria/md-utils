import { describe, expect, it } from "vitest";

import {
	CHECKPOINT_VERSION,
	checkpointComplete,
	chunkAt,
	chunkCount,
	chunkOf,
	chunkRanges,
	chunkWritten,
	emptyCheckpoint,
	pendingChunks,
	progressLine,
	resumeLine,
	settledChunk,
} from "../node/chunk";

// A RUN THAT MAY NOT HOLD THE REPOSITORY HOLDS A CHUNK OF IT — and must say where it
// is and what it has already stored. Everything here is arithmetic over plain numbers:
// no index, no disk, no heap, so a resume can be tested without dying first.

describe("the pieces of a walk", () => {
	const files = Array.from({ length: 7 }, (_unused, at) => `f${at}.ts`);

	it("cuts a list into pieces of at most `size`, last one short", () => {
		expect(chunkOf(files, 3)).toEqual([
			["f0.ts", "f1.ts", "f2.ts"],
			["f3.ts", "f4.ts", "f5.ts"],
			["f6.ts"],
		]);
		expect(chunkOf([], 3)).toEqual([]);
		expect(chunkOf(files, 7)).toHaveLength(1);
	});

	it("names the ranges without copying the items", () => {
		expect(chunkRanges(7, 3)).toEqual([
			{ from: 0, to: 3 },
			{ from: 3, to: 6 },
			{ from: 6, to: 7 },
		]);
		expect(chunkCount(7, 3)).toBe(3);
		expect(chunkRanges(0, 3)).toEqual([]);
		// The last range is clamped: a piece never reaches past the list.
		expect(chunkAt(files, { from: 6, to: 99 })).toEqual(["f6.ts"]);
	});

	it("refuses a size that is not a positive integer", () => {
		for (const size of [0, -1, 1.5, Number.NaN]) {
			expect(() => chunkOf(files, size)).toThrow(/integer of at least 1/);
			expect(() => chunkRanges(7, size)).toThrow(/integer of at least 1/);
		}
	});
});

describe("the line a long walk prints", () => {
	it("is the count so far, the total and the unit", () => {
		expect(progressLine(1200, 9400)).toBe("index: 1200 / 9400 files read\n");
		expect(progressLine(0, 0, "records")).toBe("index: 0 / 0 records read\n");
	});
});

describe("what a run remembers about the pieces it stored", () => {
	it("starts owing every piece", () => {
		const checkpoint = emptyCheckpoint(50, 120);

		expect(checkpoint).toEqual({ v: CHECKPOINT_VERSION, size: 50, total: 120, read: 0, written: [] });
		expect(pendingChunks(checkpoint)).toEqual([
			{ from: 0, to: 50 },
			{ from: 50, to: 100 },
			{ from: 100, to: 120 },
		]);
		expect(checkpointComplete(checkpoint)).toBe(false);
	});

	it("counts a stored piece once, and owes only the rest", () => {
		let checkpoint = emptyCheckpoint(50, 120);
		checkpoint = settledChunk(checkpoint, { from: 0, to: 50 });
		checkpoint = settledChunk(checkpoint, { from: 50, to: 100 });

		expect(chunkWritten(checkpoint, 0)).toBe(true);
		expect(chunkWritten(checkpoint, 2)).toBe(false);
		expect(checkpoint.read).toBe(100);
		expect(pendingChunks(checkpoint)).toEqual([{ from: 100, to: 120 }]);
		// A piece stored twice does not count twice: a retried chunk is one chunk.
		expect(settledChunk(checkpoint, { from: 0, to: 50 }).read).toBe(100);
	});

	it("says what a resumed run is doing", () => {
		const checkpoint = settledChunk(settledChunk(emptyCheckpoint(50, 120), { from: 0, to: 50 }), { from: 50, to: 100 });

		expect(resumeLine(checkpoint)).toBe("index: resuming at 100 / 120 files read (2 chunks on disk)\n");
	});

	it("owes everything when the plan changed — a checkpoint of another walk is no offset", () => {
		const checkpoint = settledChunk(emptyCheckpoint(50, 120), { from: 0, to: 50 });

		// The zone grew between runs: an offset from the old list would skip files.
		expect(pendingChunks(checkpoint, 50, 180)).toEqual(chunkRanges(180, 50));
		// Another chunk size is another walk too.
		expect(pendingChunks(checkpoint, 25, 120)).toEqual(chunkRanges(120, 25));
		// A version this code no longer writes is not read back at all.
		expect(pendingChunks({ ...checkpoint, v: CHECKPOINT_VERSION - 1 })).toEqual(chunkRanges(120, 50));
	});

	it("is complete when every piece is stored", () => {
		let checkpoint = emptyCheckpoint(3, 7);
		for (const range of chunkRanges(7, 3)) checkpoint = settledChunk(checkpoint, range);

		expect(checkpointComplete(checkpoint)).toBe(true);
		expect(pendingChunks(checkpoint)).toEqual([]);
		expect(resumeLine(checkpoint)).toBe("index: resuming at 7 / 7 files read (3 chunks on disk)\n");
	});
});
