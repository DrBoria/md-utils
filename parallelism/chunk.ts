// PORTIONS: how a long list is walked in pieces, and how the walk says where it
// is. The arithmetic here is the question a run that may not hold a whole
// repository asks: which slice of the list am I handling now. `progress.ts`
// spells the sign of life, `checkpoint.ts` remembers what already landed.
//
// NOTHING HERE TOUCHES A DISK OR A PROCESS. The caller owns the meaning of a
// chunk; this module is the arithmetic, which is what makes the resume of a real
// run testable with numbers a test can invent.

/** A half-open range over a list: `[from, to)`. */
type ChunkRange = { from: number; to: number };

const checkSize = (size: number): void => {
	if (!Number.isInteger(size) || size < 1)
		throw new RangeError(`chunk size must be an integer of at least 1, got ${size}`);
};

/** How many pieces `total` items are walked in, in pieces of at most `size`. */
const chunkCount = (total: number, size: number): number => {
	checkSize(size);

	return Math.max(0, Math.ceil(total / size));
};

/** The ranges of a walk of `total` items in pieces of at most `size`. */
const chunkRanges = (total: number, size: number): ChunkRange[] => {
	const count = chunkCount(total, size);

	return Array.from({ length: count }, (_unused, index) => ({
		from: index * size,
		to: Math.min((index + 1) * size, total),
	}));
};

/** The pieces themselves — for a caller that wants the items, not the offsets. */
const chunkOf = <T>(items: readonly T[], size: number): T[][] => {
	checkSize(size);
	const out: T[][] = [];
	for (let from = 0; from < items.length; from += size) out.push(items.slice(from, from + size));

	return out;
};

/** The items of one range, clamped to the list. */
const chunkAt = <T>(items: readonly T[], range: ChunkRange): T[] => items.slice(range.from, range.to);

export { checkSize, chunkAt, chunkCount, chunkOf, chunkRanges };
export type { ChunkRange };
