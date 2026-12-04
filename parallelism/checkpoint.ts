// WHICH PIECES LANDED. Written after each chunk the caller has stored, so a run
// that dies leaves behind both the records (in the index) and the account of how
// far they went (here). `read` counts the files of the written chunks, `written`
// names them by index — a range is derived from index and size, so nothing is
// stored twice.
//
// A checkpoint belongs to ONE plan: its `size` and `total` are the walk it
// describes. A different total (files were added, a zone grew) makes it a
// different plan, and `pendingChunks` then answers "all of it" rather than
// guessing an offset.
import { CHECKPOINT_VERSION } from "./constants";
import { checkSize, chunkRanges } from "./chunk";
import type { ChunkRange } from "./chunk";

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

/** Whether the chunk at `index` is on disk according to this checkpoint. */
const chunkWritten = (checkpoint: ChunkCheckpoint, index: number): boolean => checkpoint.written.includes(index);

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

/**
 * The ranges a resumed run still owes: every chunk of the plan not yet written. A
 * checkpoint of another plan (another size, another total) owes everything, which
 * is the only safe answer — an offset from a walk that no longer exists would skip
 * files.
 */
const pendingChunks = (
	checkpoint: ChunkCheckpoint,
	size: number = checkpoint.size,
	total: number = checkpoint.total,
): ChunkRange[] => {
	const same = checkpoint.size === size && checkpoint.total === total && checkpoint.v === CHECKPOINT_VERSION;
	const ranges = chunkRanges(total, size);
	if (!same) return ranges;

	return ranges.filter((_range, index) => !chunkWritten(checkpoint, index));
};

/** Whether the plan this checkpoint describes is fully stored. */
const checkpointComplete = (checkpoint: ChunkCheckpoint, total: number = checkpoint.total): boolean =>
	pendingChunks(checkpoint, checkpoint.size, total).length === 0;

/**
 * The body of a resumed run's line: how far the plan got, and how many chunks are
 * already stored. The label is the caller's word for what is counted and has no
 * default; the words before and after the numbers are the caller's too.
 */
const resumeLine = (checkpoint: ChunkCheckpoint, label: string): string =>
	`${checkpoint.read} / ${checkpoint.total} ${label} read (${checkpoint.written.length} chunks on disk)`;

export { checkpointComplete, chunkWritten, emptyCheckpoint, pendingChunks, resumeLine, settledChunk };
export type { ChunkCheckpoint };
