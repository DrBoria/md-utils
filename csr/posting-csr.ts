// packages/utils/csr/posting-csr.ts (pure structures over a single ArrayBuffer)

import type { CsrSectionPlan } from "./layout";
import { layoutSections, pieceOf } from "./layout";

export interface PostingCsrView {
	readonly featureCount: number;
	readonly postingCount: number;
	readonly keyHashes: BigUint64Array; // [featureCount], sorted for O(log F) binary search
	readonly offsets: Uint32Array; // [featureCount + 1], slice boundaries [offsets[i], offsets[i+1])
	readonly recordIds: Uint32Array; // [postingCount], 4 bytes per posting
	readonly counts: Uint16Array; // [postingCount], 2 bytes (occurrence count inside the record)
	readonly dfRanks: Uint32Array; // [featureCount], frozen Epoch-Pinned DF-Rank (+1.45 MB)
	readonly stopFlags: Uint8Array; // [featureCount], 1 = is_stop when df_count > DF_MAX (+0.36 MB)
}

export interface PostingCsrParts {
	readonly keyHashes: BigUint64Array;
	readonly offsets: Uint32Array;
	readonly recordIds: Uint32Array;
	readonly counts: Uint16Array;
	readonly dfRanks: Uint32Array;
	readonly stopFlags: Uint8Array;
}

/**
 * Build a `PostingCsrView` from its typed-array parts.
 *
 * The parts are placed into the view as-is; no copying occurs. The caller must ensure
 * that all typed arrays are views over the same `ArrayBuffer` for zero-copy access.
 */
export function buildPostingCsrView(parts: PostingCsrParts): PostingCsrView {
	return {
		featureCount: parts.keyHashes.length,
		postingCount: parts.recordIds.length,
		keyHashes: parts.keyHashes,
		offsets: parts.offsets,
		recordIds: parts.recordIds,
		counts: parts.counts,
		dfRanks: parts.dfRanks,
		stopFlags: parts.stopFlags,
	};
}

/**
 * Split a `PostingCsrView` back into its typed-array parts.
 *
 * This is the inverse of `buildPostingCsrView`; each part is the original typed array.
 */
export function decomposePostingCsrView(view: PostingCsrView): PostingCsrParts {
	return {
		keyHashes: view.keyHashes,
		offsets: view.offsets,
		recordIds: view.recordIds,
		counts: view.counts,
		dfRanks: view.dfRanks,
		stopFlags: view.stopFlags,
	};
}

/**
 * Every distinct record id named by the posting rows, ascending.
 *
 * One pass over `recordIds`; the caller uses the ids to bound a dense BitSet or
 * to stream the records of the view one at a time (§2.6 step 6).
 */
export function postingRecordIds(view: PostingCsrView): number[] {
	const seen = new Set<number>();
	for (let row = 0; row < view.postingCount; row += 1) {
		const recordId = view.recordIds[row];
		if (recordId !== undefined) seen.add(recordId);
	}
	return Array.from(seen).sort((left, right) => left - right);
}

/**
 * Binary layout of a `PostingCsrView` for snapshot or IPC:
 *
 *   featureCount: uint32
 *   postingCount: uint32
 *   keyHashes:    featureCount * 8 bytes (BigUint64Array, little-endian)
 *   offsets:      (featureCount + 1) * 4 bytes (Uint32Array)
 *   recordIds:    postingCount * 4 bytes (Uint32Array)
 *   counts:       postingCount * 2 bytes (Uint16Array)
 *   dfRanks:      featureCount * 4 bytes (Uint32Array)
 *   stopFlags:    featureCount * 1 byte (Uint8Array)
 *
 * Each section starts at an offset that is a multiple of its element width
(`alignOffset` in `./layout`), so the `dfRanks: Uint32Array` block following
`counts` cannot land on an odd offset when `postingCount` is odd. The padding
between sections is zeros.

Total size varies with the alignment padding, so it is not a closed formula over
`F` and `P`; both the writer and the reader derive it from the same
`{alignment, byteLength}` plans in one `layoutSections` pass.

This layout matches the architecture document's description: all numeric arrays are
plain typed arrays stored inline after the two counts, in little-endian order.
*/
export function serializePostingCsrView(view: PostingCsrView): Uint8Array {
	const HEADER_BYTES = 8;
	const header = new DataView(new ArrayBuffer(HEADER_BYTES));
	header.setUint32(0, view.featureCount, true);
	header.setUint32(4, view.postingCount, true);

	const plans: CsrSectionPlan[] = [
		{ alignment: 8, byteLength: view.keyHashes.byteLength },
		{ alignment: 4, byteLength: view.offsets.byteLength },
		{ alignment: 4, byteLength: view.recordIds.byteLength },
		{ alignment: 2, byteLength: view.counts.byteLength },
		{ alignment: 4, byteLength: view.dfRanks.byteLength },
		{ alignment: 1, byteLength: view.stopFlags.byteLength },
	];

	const { starts, total } = layoutSections(HEADER_BYTES, plans);
	const out = new Uint8Array(total);
	out.set(new Uint8Array(header.buffer), 0);

	const sections = [view.keyHashes, view.offsets, view.recordIds, view.counts, view.dfRanks, view.stopFlags];
	for (let i = 0; i < sections.length; i++) {
		out.set(new Uint8Array(sections[i].buffer, sections[i].byteOffset, sections[i].byteLength), starts[i]);
	}

	return out;
}

/**
 * Rebuild a `PostingCsrView` from the serialized bytes produced by `serializePostingCsrView`.
 *
 * The typed arrays land on the buffer the caller handed in: without a copy while every section
 * offset is a multiple of its element width — always true for bytes written by
 * `serializePostingCsrView` — and with a copy of that one section otherwise. The copy exists
 * because a caller may pass a subarray of any buffer (a slice of a snapshot file, for
 * example), and a TypedArray refuses a start offset that is not a multiple of its width.
 */
export function deserializePostingCsrView(bytes: Uint8Array): PostingCsrView {
	const HEADER_BYTES = 8;
	if (bytes.byteLength < HEADER_BYTES) {
		throw new Error("PostingCSR deserialize: input too short for header");
	}
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const featureCount = dv.getUint32(0, true);
	const postingCount = dv.getUint32(4, true);

	// The same `{alignment, byteLength}` set and the same pass as the serializer:
	// the write and read layout is set by the same `layoutSections` call.
	const plans: CsrSectionPlan[] = [
		{ alignment: 8, byteLength: featureCount * 8 },
		{ alignment: 4, byteLength: (featureCount + 1) * 4 },
		{ alignment: 4, byteLength: postingCount * 4 },
		{ alignment: 2, byteLength: postingCount * 2 },
		{ alignment: 4, byteLength: featureCount * 4 },
		{ alignment: 1, byteLength: featureCount },
	];
	const { starts, total } = layoutSections(HEADER_BYTES, plans);
	if (bytes.byteLength < total) {
		throw new Error("PostingCSR deserialize: input too short for declared sizes");
	}

	const u64 = (i: number, length: number): BigUint64Array => {
		const p = pieceOf(bytes, starts[i], plans[i].byteLength, plans[i].alignment);
		return new BigUint64Array(p.arrayBuffer, p.byteOffset, length);
	};
	const u32 = (i: number, length: number): Uint32Array => {
		const p = pieceOf(bytes, starts[i], plans[i].byteLength, plans[i].alignment);
		return new Uint32Array(p.arrayBuffer, p.byteOffset, length);
	};
	const u16 = (i: number, length: number): Uint16Array => {
		const p = pieceOf(bytes, starts[i], plans[i].byteLength, plans[i].alignment);
		return new Uint16Array(p.arrayBuffer, p.byteOffset, length);
	};
	const u8 = (i: number, length: number): Uint8Array => {
		const p = pieceOf(bytes, starts[i], plans[i].byteLength, plans[i].alignment);
		return new Uint8Array(p.arrayBuffer, p.byteOffset, length);
	};

	return {
		featureCount,
		postingCount,
		keyHashes: u64(0, featureCount),
		offsets: u32(1, featureCount + 1),
		recordIds: u32(2, postingCount),
		counts: u16(3, postingCount),
		dfRanks: u32(4, featureCount),
		stopFlags: u8(5, featureCount),
	};
}