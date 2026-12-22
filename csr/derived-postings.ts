// packages/utils/csr/derived-postings.ts
//
// An in-memory posting overlay on top of a `PostingCsrView`: a product's filter
// stage may derive keys that no tap emitted (for example, classification keys),
// and the matcher stage must see them through the same view. The overlay is
// pure — the input view is never modified — and it lives only for the run: it is
// not persisted to the posting snapshot.

import { blake2b64 } from "../hash/layer-hash";
import { buildPostingCsrView } from "./posting-csr";
import type { PostingCsrView } from "./posting-csr";

/** One derived key and the record ids that carry it. */
export interface DerivedPostingEntry {
	readonly keyString: string;
	readonly recordIds: readonly number[];
}

interface FeatureRow {
	readonly records: Map<number, number>;
	readonly dfRank: number;
	readonly stopFlag: number;
}

const compareBigInt = (left: bigint, right: bigint): number => (left < right ? -1 : left > right ? 1 : 0);

const compareNumber = (left: number, right: number): number => (left < right ? -1 : left > right ? 1 : 0);

/**
 * Return a new `PostingCsrView` that carries every posting of `view` plus the
 * postings named by `entries`.
 *
 * Keys are sorted by hash (the CSR invariant `lowerBound` relies on), records
 * inside one feature are sorted by id, and an entry whose key already exists in
 * the view unions its record ids with the existing postings. An entry with no
 * record ids adds no feature.
 */
export function withDerivedPostings(
	view: PostingCsrView,
	entries: readonly DerivedPostingEntry[],
): PostingCsrView {
	const features = new Map<bigint, FeatureRow>();

	for (let featureIndex = 0; featureIndex < view.featureCount; featureIndex += 1) {
		const keyHash = view.keyHashes[featureIndex] ?? BigInt(0);
		const records = new Map<number, number>();
		const start = view.offsets[featureIndex] ?? 0;
		const end = view.offsets[featureIndex + 1] ?? start;
		for (let row = start; row < end; row += 1) {
			const recordId = view.recordIds[row];
			const count = view.counts[row];
			if (recordId !== undefined && count !== undefined) records.set(recordId, count);
		}
		features.set(keyHash, {
			records,
			dfRank: view.dfRanks[featureIndex] ?? 1,
			stopFlag: view.stopFlags[featureIndex] ?? 0,
		});
	}

	for (const entry of entries) {
		if (entry.recordIds.length === 0) continue;
		const keyHash = blake2b64(entry.keyString);
		let feature = features.get(keyHash);
		if (feature === undefined) {
			feature = { records: new Map<number, number>(), dfRank: 1, stopFlag: 0 };
			features.set(keyHash, feature);
		}
		for (const recordId of entry.recordIds) {
			if (!feature.records.has(recordId)) feature.records.set(recordId, 1);
		}
	}

	const sortedKeys = Array.from(features.keys()).sort(compareBigInt);
	const featureCount = sortedKeys.length;
	let postingCount = 0;
	for (const keyHash of sortedKeys) {
		postingCount += features.get(keyHash)?.records.size ?? 0;
	}

	const keyHashes = new BigUint64Array(featureCount);
	const offsets = new Uint32Array(featureCount + 1);
	const recordIds = new Uint32Array(postingCount);
	const counts = new Uint16Array(postingCount);
	const dfRanks = new Uint32Array(featureCount);
	const stopFlags = new Uint8Array(featureCount);

	let write = 0;
	for (let featureIndex = 0; featureIndex < featureCount; featureIndex += 1) {
		const keyHash = sortedKeys[featureIndex] ?? BigInt(0);
		const feature = features.get(keyHash);
		keyHashes[featureIndex] = keyHash;
		offsets[featureIndex] = write;
		dfRanks[featureIndex] = feature?.dfRank ?? 1;
		stopFlags[featureIndex] = feature?.stopFlag ?? 0;
		if (feature === undefined) continue;
		const ids = Array.from(feature.records.keys()).sort(compareNumber);
		for (const recordId of ids) {
			recordIds[write] = recordId;
			counts[write] = feature.records.get(recordId) ?? 1;
			write += 1;
		}
	}
	offsets[featureCount] = write;

	return buildPostingCsrView({ keyHashes, offsets, recordIds, counts, dfRanks, stopFlags });
}
