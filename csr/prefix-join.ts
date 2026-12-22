// packages/utils/csr/prefix-join.ts
// Merge / intersect by key-hash prefix, over the sorted `keyHashes` of a
// `PostingCsrView`. The keys in a posting index are BLAKE2b-64 hashes, not the
// key strings they were hashed from, so a "prefix" here is a
// prefix of the *sorted numeric order*: the contiguous slice of `keyHashes` that
// shares a common leading span with the queried key. Binary search locates the
// slice start; the slice end is the first key that diverges.
//
// No hashing happens here: the caller hashes the key string (BLAKE2b-64, §2.1/§2.3)
// and hands the `bigint` in. This module only slices the sorted array.

import type { PostingCsrView } from "./posting-csr";

/**
 * Binary-search the sorted `keyHashes` for the first index whose key is
 * `>= target`. Returns `keyHashes.length` when every key is `< target`.
 *
 * O(log featureCount), the same bound the architecture document quotes for the
 * inverted lookup (`key_hash -> [(record_id, count)]`).
 */
export function lowerBound(keyHashes: BigUint64Array, target: bigint): number {
	let low = 0;
	let high = keyHashes.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if (keyHashes[mid] < target) {
			low = mid + 1;
		} else {
			high = mid;
		}
	}
	return low;
}

/**
 * Binary-search the sorted `keyHashes` for the first index whose key is
 * `> target`. Returns `keyHashes.length` when every key is `<= target`.
 */
export function upperBound(keyHashes: BigUint64Array, target: bigint): number {
	let low = 0;
	let high = keyHashes.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if (keyHashes[mid] <= target) {
			low = mid + 1;
		} else {
			high = mid;
		}
	}
	return low;
}

/**
 * The contiguous slice `[start, end)` of `keyHashes` whose keys share the leading
 * span of the key at `start`. Two keys share a prefix when their most significant
 * bits agree up to the first differing bit; here we take the convention that the
 * whole key is its own prefix, so the slice is the run of equal-or-adjacent keys
 * that the caller's `prefixBits` selects.
 *
 * `prefixBits` is the number of leading bits of the key that must match. When it
 * is `0`, the whole array is one slice. When it equals `64` (the width of a
 * `BigUint64`), only keys exactly equal to `key` are in the slice.
 *
 * Returns `[start, end)`, clamped to the array bounds.
 */
export function prefixRange(view: PostingCsrView, key: bigint, prefixBits: number): [number, number] {
	const { keyHashes } = view;
	if (prefixBits <= 0) {
		return [0, keyHashes.length];
	}
	if (prefixBits >= 64) {
		const start = lowerBound(keyHashes, key);
		const end = upperBound(keyHashes, key);
		return [start, end];
	}
	// Mask off the low `64 - prefixBits` bits of the query key to get the leading span.
	const shift = BigInt(64 - prefixBits);
	const masked = key >> shift;
	// Find the first index whose masked key is `> masked`: everything before it has a
	// masked key `<= masked`, and because the array is sorted by full key, the run of
	// keys sharing the masked prefix is contiguous.
	let low = 0;
	let high = keyHashes.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if (keyHashes[mid] >> shift <= masked) {
			low = mid + 1;
		} else {
			high = mid;
		}
	}
	const end = low;
	// The slice starts at the first index whose masked key equals `masked`.
	let start = 0;
	while (start < end && (keyHashes[start] >> shift) < masked) {
		start += 1;
	}
	return [start, end];
}

/**
 * The posting slice `[offsets[i], offsets[i+1])` of one feature: the record ids and
 * counts of every record that carries key `keyHashes[i]`.
 *
 * This is the O(1) zero-copy slice the architecture document describes for the
 * inverted lookup: `recordIds` and `counts` are read in place, no copy.
 */
export function postingsOf(view: PostingCsrView, featureIndex: number): { recordIds: Uint32Array; counts: Uint16Array; start: number; end: number } {
	const start = view.offsets[featureIndex];
	const end = view.offsets[featureIndex + 1];
	return {
		recordIds: view.recordIds.subarray(start, end),
		counts: view.counts.subarray(start, end),
		start,
		end,
	};
}

/**
 * Merge the posting slices of every feature whose key shares the prefix of `key`.
 *
 * The result is the concatenation of the per-feature slices, in feature order. This
 * is the "join" half of prefix-join: several keys that share a prefix are merged
 * into one run of postings. Duplicate record ids are NOT removed here — the caller decides
 * whether duplicates matter (a record may carry two keys of the prefix).
 */
export function joinByPrefix(view: PostingCsrView, key: bigint, prefixBits: number): { recordIds: Uint32Array; counts: Uint16Array } {
	const [start, end] = prefixRange(view, key, prefixBits);
	let total = 0;
	for (let i = start; i < end; i += 1) {
		total += view.offsets[i + 1] - view.offsets[i];
	}
	const recordIds = new Uint32Array(total);
	const counts = new Uint16Array(total);
	let write = 0;
	for (let i = start; i < end; i += 1) {
		const from = view.offsets[i];
		const to = view.offsets[i + 1];
		recordIds.set(view.recordIds.subarray(from, to), write);
		counts.set(view.counts.subarray(from, to), write);
		write += to - from;
	}
	return { recordIds: recordIds.subarray(0, write), counts: counts.subarray(0, write) };
}

/**
 * Intersect the posting slices of two prefix ranges by record id.
 *
 * Both ranges must be sorted by record id (the architecture stores postings grouped
 * by feature, and within a feature by record id, so a single-feature slice is
 * already sorted). The result is the set of record ids present in both, with the
 * count from the first range. This is the "intersect" half: two prefixes (or two
 * individual keys) are intersected to find the records that carry both.
 */
export function intersectByPrefix(a: PostingCsrView, aKey: bigint, aBits: number, b: PostingCsrView, bKey: bigint, bBits: number): { recordIds: Uint32Array; counts: Uint16Array } {
	const [aStart, aEnd] = prefixRange(a, aKey, aBits);
	const [bStart, bEnd] = prefixRange(b, bKey, bBits);

	// Build a sorted set of b's record ids for O(log n) lookup.
	const bIds: number[] = [];
	for (let i = bStart; i < bEnd; i += 1) {
		const from = b.offsets[i];
		const to = b.offsets[i + 1];
		for (let j = from; j < to; j += 1) {
			bIds.push(b.recordIds[j]);
		}
	}
	bIds.sort((x, y) => x - y);

	const outIds: number[] = [];
	const outCounts: number[] = [];
	for (let i = aStart; i < aEnd; i += 1) {
		const from = a.offsets[i];
		const to = a.offsets[i + 1];
		for (let j = from; j < to; j += 1) {
			const id = a.recordIds[j];
			if (bIds.includes(id)) {
				outIds.push(id);
				outCounts.push(a.counts[j]);
			}
		}
	}
	return { recordIds: Uint32Array.from(outIds), counts: Uint16Array.from(outCounts) };
}