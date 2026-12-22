// packages/utils/csr/layout.ts (section layout of the CSR in one buffer)
//
// One scheme for both CSR views: a section starts at an offset that is a multiple of its
// own element width — otherwise the TypedArray does not lay over the buffer and
// the constructor throws `RangeError: start offset ... should be a multiple of N`.
// Without the padding a section whose length is an odd multiple of 2 (a `Uint16Array`
// of odd `postingCount`, for example) leaves the next `Uint32Array` misaligned.
//
// Offsets are counted from the START of the underlying ArrayBuffer, not from the start of
// the piece: the caller passes a `Uint8Array` that may be a subarray with a
// non-multiple `byteOffset`. The serializer and the deserializer call the same
// `layoutSections`,
// so the write and the read layout cannot diverge.

/** A section description for the layout: its length and its multiple offset (the element width). */
export interface CsrSectionPlan {
	readonly alignment: number;
	readonly byteLength: number;
}

/** The nearest offset not less than `offset`, a multiple of `alignment`. */
export function alignOffset(offset: number, alignment: number): number {
	return alignment <= 1 ? offset : offset + ((alignment - (offset % alignment)) % alignment);
}

/**
 * Walk the sections one after another, aligning each section's start.
 *
 * @param startOffset - the absolute offset in the underlying ArrayBuffer where the body starts
 * @param sections - the sections in the order they lie in the buffer
 * @returns `starts[i]` — the absolute start of `sections[i]`, `total` — the end of the last section
 */
export function layoutSections(startOffset: number, plans: readonly CsrSectionPlan[]): { readonly starts: readonly number[]; readonly total: number } {
	const starts: number[] = [];
	let offset = startOffset;
	for (const plan of plans) {
		offset = alignOffset(offset, plan.alignment);
		starts.push(offset);
		offset += plan.byteLength;
	}
	return { starts, total: offset };
}

/** A section as a "buffer + absolute offset" pair, fit for the TypedArray constructor. */
export interface CsrPiece {
	readonly arrayBuffer: ArrayBufferLike;
	readonly byteOffset: number;
}

/**
 * The "buffer + absolute offset" pair for a section, fit for the TypedArray constructor.
 *
 * TypedArray requires its absolute offset in the underlying ArrayBuffer
 * to be a multiple of the element width. Normally it is (the serializer aligns every section), but
 * the caller may hand us a subarray of some other buffer — then the section is
 * copied into a buffer of its own so the values still read correctly.
 *
 * @param bytes - the body of the CSR view (a subarray of any buffer)
 * @param relStart - the section offset from the start of the body
 * @param byteLength - the section length in bytes
 * @param alignment - the multiple offset of the section (its element width)
 */
export function pieceOf(bytes: Uint8Array, relStart: number, byteLength: number, alignment: number): CsrPiece {
	const absStart = bytes.byteOffset + relStart;
	if (alignment <= 1 || absStart % alignment === 0) {
		return { arrayBuffer: bytes.buffer, byteOffset: absStart };
	}
	// The absolute offset is not a multiple of the element width — the TypedArray cannot lie here.
	// The section is copied into a buffer of its own (its offset is 0), values still read correctly.
	const copy = new Uint8Array(byteLength);
	copy.set(bytes.subarray(relStart, relStart + byteLength));
	return { arrayBuffer: copy.buffer, byteOffset: 0 };
}