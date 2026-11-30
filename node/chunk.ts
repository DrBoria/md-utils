// PORTIONS: how a long list is walked in pieces, how the walk says where it is, and
// what a run leaves behind about the pieces it already stored.
//
// The three questions are one idea and one module: a run that may not hold a whole
// repository holds a chunk of it (`chunkOf`), says which file it is on (`progressLine`
// — the only sign of life a slow run gives), and writes down which chunks landed
// (`ChunkCheckpoint`), so that a run killed at file 9 000 of 12 000 starts again from
// what is on disk instead of from nothing.
//
// NOTHING HERE TOUCHES A DISK OR A PROCESS. The caller owns the index, the stderr and
// the meaning of a chunk; this module is the arithmetic and the sentences, which is
// what makes the resume of a real run testable with numbers a test can invent.

/** A half-open range over a list: `[from, to)`. */
type ChunkRange = { from: number; to: number };

const checkSize = (size: number): void => {
	if (!Number.isInteger(size) || size < 1) throw new RangeError(`chunk size must be an integer of at least 1, got ${size}`);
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

/**
 * The line a long walk prints: `index: 1200 / 9400 files read`. The label says what
 * is being counted — `files`, `records`, whatever the caller calls its unit.
 */
const progressLine = (read: number, total: number, label = "files"): string => `index: ${read} / ${total} ${label} read\n`;

/** The version of the stored checkpoint shape: bump when its meaning changes. */
const CHECKPOINT_VERSION = 1;

/**
 * WHICH PIECES LANDED. Written after each chunk the caller has stored, so a run that
 * dies leaves behind both the records (in the index) and the account of how far they
 * went (here). `read` counts the files of the written chunks, `written` names them by
 * index — a range is derived from index and size, so nothing is stored twice.
 *
 * A checkpoint belongs to ONE plan: its `size` and `total` are the walk it describes.
 * A different total (files were added, a zone grew) makes it a different plan, and
 * `pendingChunks` then answers "all of it" rather than guessing an offset.
 */
type ChunkCheckpoint = {
	v: number;
	size: number;
	total: number;
	read: number;
	written: number[];
};

/** A checkpoint of a walk that has stored nothing yet. */
const emptyCheckpoint = (size: number, total: number): ChunkCheckpoint => {
	checkSize(size);

	return { v: CHECKPOINT_VERSION, size, total: Math.max(0, total), read: 0, written: [] };
};

/** The checkpoint after the chunk at `range` landed: its files counted, its index named. */
const settledChunk = (checkpoint: ChunkCheckpoint, range: ChunkRange): ChunkCheckpoint => {
	const index = Math.floor(range.from / checkpoint.size);
	// A retried chunk is one chunk: the second landing of the same range counts nothing.
	if (chunkWritten(checkpoint, index)) return checkpoint;

	return {
		...checkpoint,
		total: Math.max(checkpoint.total, range.to),
		read: checkpoint.read + (range.to - range.from),
		written: [...checkpoint.written, index],
	};
};

/** Whether the chunk at `index` is on disk according to this checkpoint. */
const chunkWritten = (checkpoint: ChunkCheckpoint, index: number): boolean => checkpoint.written.includes(index);

/**
 * The ranges a resumed run still owes: every chunk of the plan not yet written. A
 * checkpoint of another plan (another size, another total) owes everything, which is
 * the only safe answer — an offset from a walk that no longer exists would skip files.
 */
const pendingChunks = (checkpoint: ChunkCheckpoint, size: number = checkpoint.size, total: number = checkpoint.total): ChunkRange[] => {
	const same = checkpoint.size === size && checkpoint.total === total && checkpoint.v === CHECKPOINT_VERSION;
	const ranges = chunkRanges(total, size);
	if (!same) return ranges;

	return ranges.filter((_range, index) => !chunkWritten(checkpoint, index));
};

/** Whether the plan this checkpoint describes is fully stored. */
const checkpointComplete = (checkpoint: ChunkCheckpoint, total: number = checkpoint.total): boolean =>
	pendingChunks(checkpoint, checkpoint.size, total).length === 0;

/** What a resumed run says it is doing: where the previous one stopped, and how much is left. */
const resumeLine = (checkpoint: ChunkCheckpoint, total: number = checkpoint.total, label = "files"): string =>
	`index: resuming at ${checkpoint.read} / ${total} ${label} read (${checkpoint.written.length} chunks on disk)\n`;

export {
	CHECKPOINT_VERSION,
	chunkAt,
	chunkCount,
	chunkOf,
	chunkRanges,
	settledChunk,
	chunkWritten,
	emptyCheckpoint,
	pendingChunks,
	checkpointComplete,
	progressLine,
	resumeLine,
};
export type { ChunkCheckpoint, ChunkRange };
