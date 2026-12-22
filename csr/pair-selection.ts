// ── PAIR SELECTION OVER A POSTING INDEX ──────────────────────────────────────
//
// The blocking step of the filter stage (§2.4: "the pair is selected by the
// intersection ... containment — the share of shared keys — is above the
// selection threshold"). Two records form a pair when the Jaccard containment of
// their non-stop stream-2 key sets reaches `containmentThreshold`:
//
//     |keys(a) ∩ keys(b)| / |keys(a) ∪ keys(b)| >= containmentThreshold
//
// A key counts once per record regardless of its multiplicity (`counts`), and a
// stop key (`stopFlags`, the dictionary's `is_stop`) is excluded from both sides
// of the ratio: a key present in almost every record would turn its block into
// the quadratic N² product this step exists to avoid.
//
// The walk is over key blocks, not over all record pairs: every key of the
// sorted dictionary names a block of records (`postingsOf` for the block's
// slice), and the combinations inside a block are the pairs sharing that key.
// The first pass over the blocks counts the non-stop keys of each record (the
// denominator of the ratio); the second pass counts the shared keys of each
// pair and admits it the first time its share reaches the threshold. A pair
// whose remaining keys can no longer lift the share to the threshold is dropped
// from the counters, so the pair table stays proportional to the promising
// pairs, not to every pair that ever shared a key.
//
// Stateless: no database, no parser. Plain typed arrays in, plain arrays out;
// the result is deterministic on every run.

import type { PostingCsrView } from "./posting-csr";
import { postingsOf, prefixRange } from "./prefix-join";

/** One unordered pair of record ids, ascending. Pairs are returned unique. */
export interface SelectedPair {
	readonly a: number;
	readonly b: number;
}

/** A key block of the dictionary: the contiguous feature run of one key hash. */
interface KeyBlock {
	readonly start: number;
	readonly end: number;
}

/** The parameters of the selection: the record restriction, the share threshold and the optional block-size guard. */
export interface PairSelectionOptions {
	/**
	 * Restrict both ends of every pair to these record ids — the records of the
	 * changed files of the run (§1.4 step 5: the selection takes the changed
	 * files' records); `null` or an empty set means every record the view holds.
	 */
	readonly recordIdsRestriction: ReadonlySet<number> | null;
	/** Minimum Jaccard containment |keys(a) ∩ keys(b)| / |keys(a) ∪ keys(b)| for a pair to be selected, in (0, 1]. */
	readonly containmentThreshold: number;
	/**
	 * Optional guard: a key shared by more than this many records is treated as
	 * a stop key for this call (its block yields no pairs and is excluded from
	 * the containment sets), even when `stopFlags` does not mark it.
	 */
	readonly maxSharedCount?: number;
}

/** The distinct record ids of one key block, written into `out` (cleared first). */
const distinctRecordsOf = (view: PostingCsrView, block: KeyBlock, out: number[]): void => {
	out.length = 0;
	const seen = new Set<number>();
	for (let feature = block.start; feature < block.end; feature += 1) {
		const slice = postingsOf(view, feature);
		for (const recordId of Array.from(slice.recordIds)) {
			if (seen.has(recordId)) continue;
			seen.add(recordId);
			out.push(recordId);
		}
	}
};

/**
 * The selected pairs: every unordered pair of records whose non-stop stream-2
 * key sets meet at `containmentThreshold` or above.
 *
 * For each key block the distinct records of its posting slice are combined;
 * `recordIdsRestriction` filters both ends of a pair when one is given. The
 * shared-key count of a pair lives in a two-level numeric map (record id →
 * record id → count); a pair enters the result once, when its share
 * `shared / (|keys(a)| + |keys(b)| - shared)` reaches the threshold. Pairs are
 * unique, ids ascending, sorted by `a` then `b` — deterministic.
 */
export function pairsFromIndex(view: PostingCsrView, options: PairSelectionOptions): SelectedPair[] {
	const { recordIdsRestriction, containmentThreshold, maxSharedCount } = options;
	if (
		typeof containmentThreshold !== "number" ||
		!Number.isFinite(containmentThreshold) ||
		containmentThreshold <= 0 ||
		containmentThreshold > 1
	) {
		throw new RangeError(
			`pairsFromIndex: containmentThreshold must be a finite number in (0, 1], got ${String(containmentThreshold)}`,
		);
	}
	if (maxSharedCount !== undefined && (!Number.isSafeInteger(maxSharedCount) || maxSharedCount < 1)) {
		throw new RangeError(`pairsFromIndex: maxSharedCount must be a positive integer, got ${String(maxSharedCount)}`);
	}
	const restriction =
		recordIdsRestriction !== null && recordIdsRestriction.size > 0 ? recordIdsRestriction : null;

	// Pass 1: the non-stop key blocks and the non-stop key count of every record
	// (the size of its containment key set).
	const blocks: KeyBlock[] = [];
	const keyCountByRecord = new Map<number, number>();
	const scratch: number[] = [];
	let featureIndex = 0;
	while (featureIndex < view.featureCount) {
		const keyHash = view.keyHashes[featureIndex];
		if (keyHash === undefined) break;
		const [rangeStart, rangeEnd] = prefixRange(view, keyHash, 64);
		if (rangeEnd <= featureIndex) {
			featureIndex += 1;
			continue;
		}
		const blockStart = Math.max(rangeStart, featureIndex);
		featureIndex = rangeEnd;
		if ((view.stopFlags[blockStart] ?? 0) !== 0) continue;

		const block: KeyBlock = { start: blockStart, end: rangeEnd };
		distinctRecordsOf(view, block, scratch);
		if (maxSharedCount !== undefined && scratch.length > maxSharedCount) continue;
		for (const recordId of scratch) {
			keyCountByRecord.set(recordId, (keyCountByRecord.get(recordId) ?? 0) + 1);
		}
		blocks.push(block);
	}

	// Pass 2: combinations inside each block; a pair's shared-key count grows by
	// one per block the two records share.
	const sharedKeyCounts = new Map<number, Map<number, number>>();
	const processedByRecord = new Map<number, number>();
	const pairs: SelectedPair[] = [];
	const ADMITTED = Number.POSITIVE_INFINITY;
	const blockRecords: number[] = [];
	const pairRecords: number[] = [];

	const shareIsReachable = (left: number, right: number, shared: number): boolean => {
		const sizeLeft = keyCountByRecord.get(left) ?? 0;
		const sizeRight = keyCountByRecord.get(right) ?? 0;
		const remainingLeft = sizeLeft - (processedByRecord.get(left) ?? 0);
		const remainingRight = sizeRight - (processedByRecord.get(right) ?? 0);
		const maxFinal = shared + Math.min(remainingLeft, remainingRight);
		if (maxFinal <= 0) return false;
		const unionAtMax = sizeLeft + sizeRight - maxFinal;
		return unionAtMax > 0 && maxFinal / unionAtMax >= containmentThreshold;
	};

	// Drop every pair omitted by a block from a still-unreachable stretch.
	const sweep = (): void => {
		for (const [left, byRight] of Array.from(sharedKeyCounts.entries())) {
			const sizeLeft = keyCountByRecord.get(left) ?? 0;
			const remainingLeft = sizeLeft - (processedByRecord.get(left) ?? 0);
			for (const [right, shared] of Array.from(byRight.entries())) {
				if (shared === ADMITTED) continue;
				const sizeRight = keyCountByRecord.get(right) ?? 0;
				const remainingRight = sizeRight - (processedByRecord.get(right) ?? 0);
				const maxFinal = shared + Math.min(remainingLeft, remainingRight);
				const unionAtMax = sizeLeft + sizeRight - maxFinal;
				if (maxFinal <= 0 || unionAtMax <= 0 || maxFinal / unionAtMax < containmentThreshold) {
					byRight.delete(right);
				}
			}
			if (byRight.size === 0) sharedKeyCounts.delete(left);
		}
	};

	const sweepEvery = Math.max(1, Math.floor(blocks.length / 4));
	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		const block = blocks[blockIndex];
		if (block === undefined) continue;
		distinctRecordsOf(view, block, blockRecords);
		for (const recordId of blockRecords) {
			processedByRecord.set(recordId, (processedByRecord.get(recordId) ?? 0) + 1);
		}

		pairRecords.length = 0;
		for (const recordId of blockRecords) {
			if (restriction !== null && !restriction.has(recordId)) continue;
			pairRecords.push(recordId);
		}
		if (pairRecords.length >= 2) {
			pairRecords.sort((left, right) => left - right);
			for (let i = 0; i < pairRecords.length - 1; i += 1) {
				const left = pairRecords[i];
				if (left === undefined) continue;
				for (let j = i + 1; j < pairRecords.length; j += 1) {
					const right = pairRecords[j];
					if (right === undefined) continue;
					let byRight = sharedKeyCounts.get(left);
					if (byRight === undefined) {
						byRight = new Map<number, number>();
						sharedKeyCounts.set(left, byRight);
					}
					const previous = byRight.get(right);
					if (previous === ADMITTED) continue;
					const next = (previous ?? 0) + 1;
					const sizeLeft = keyCountByRecord.get(left) ?? 0;
					const sizeRight = keyCountByRecord.get(right) ?? 0;
					const union = sizeLeft + sizeRight - next;
					if (union > 0 && next / union >= containmentThreshold) {
						byRight.set(right, ADMITTED);
						pairs.push({ a: left, b: right });
						continue;
					}
					if (!shareIsReachable(left, right, next)) {
						byRight.delete(right);
						if (byRight.size === 0) sharedKeyCounts.delete(left);
						continue;
					}
					byRight.set(right, next);
				}
			}
		}
		if ((blockIndex + 1) % sweepEvery === 0) sweep();
	}

	pairs.sort((left, right) => left.a - right.a || left.b - right.b);
	return pairs;
}