// packages/utils/csr/bitset.ts
// Dense bitset over a Uint32Array, per §2.1:
//   ⌈N/8⌉ bytes for N bits; AND, OR, ANDNOT, SET, CLR — masks for where/ignore/dynamic keys.
//
// The mask algebra is pure: every operation takes two bitsets and returns a new one,
// except the in-place mutations (`set`, `clear`) which are useful for accumulator loops.

/**
 * Create a dense bitset with `nBits` bits, all zero.
 *
 * Size: ⌈nBits/32⌉ Uint32 words (each word is 32 bits = 4 bytes).
 * The underlying `Uint32Array` is owned by the returned object.
 */
export function createBitSet(nBits: number): Uint32Array {
	if (nBits < 0 || !Number.isSafeInteger(nBits)) {
		throw new RangeError(`BitSet size must be a non-negative safe integer, got ${nBits}`);
	}
	const wordCount = Math.ceil(nBits / 32);
	return new Uint32Array(wordCount);
}

/**
 * Get the bit at position `i` (0-indexed from least significant bit of word 0).
 *
 * Returns 0 or 1. Throws if `i >= bits.length * 32`.
 */
export function getBit(bits: Uint32Array, i: number): number {
	if (i < 0 || i >= bits.length * 32) {
		throw new RangeError(`Bit index ${i} out of range (bitset has ${bits.length * 32} bits)`);
	}
	const wordIndex = i >>> 5; // i / 32
	const bitIndex = i & 31; // i % 32
	return (bits[wordIndex] >>> bitIndex) & 1;
}

/**
 * Set the bit at position `i` to 1. Mutates `bits` in place.
 */
export function setBit(bits: Uint32Array, i: number): void {
	if (i < 0 || i >= bits.length * 32) {
		throw new RangeError(`Bit index ${i} out of range (bitset has ${bits.length * 32} bits)`);
	}
	const wordIndex = i >>> 5;
	const bitIndex = i & 31;
	bits[wordIndex] |= 1 << bitIndex;
}

/**
 * Clear the bit at position `i` to 0. Mutates `bits` in place.
 */
export function clearBit(bits: Uint32Array, i: number): void {
	if (i < 0 || i >= bits.length * 32) {
		throw new RangeError(`Bit index ${i} out of range (bitset has ${bits.length * 32} bits)`);
	}
	const wordIndex = i >>> 5;
	const bitIndex = i & 31;
	bits[wordIndex] &= ~(1 << bitIndex);
}

/**
 * Logical AND of two bitsets: `(a[i] & b[i])` for every word `i`.
 *
 * The result has the same length as the longer input; zero-padding is implicit.
 */
export function and(a: Uint32Array, b: Uint32Array): Uint32Array {
	const len = Math.max(a.length, b.length);
	const out = new Uint32Array(len);
	for (let i = 0; i < len; i++) {
		out[i] = (a[i] ?? 0) & (b[i] ?? 0);
	}
	return out;
}

/**
 * Logical OR of two bitsets: `(a[i] | b[i])` for every word `i`.
 *
 * The result has the same length as the longer input; zero-padding is implicit.
 */
export function or(a: Uint32Array, b: Uint32Array): Uint32Array {
	const len = Math.max(a.length, b.length);
	const out = new Uint32Array(len);
	for (let i = 0; i < len; i++) {
		out[i] = (a[i] ?? 0) | (b[i] ?? 0);
	}
	return out;
}

/**
 * Logical AND NOT of two bitsets: `(a[i] & ~b[i])` for every word `i`.
 *
 * This is the set-difference operation: `A ANDNOT B` = elements in A but not in B.
 * The result has the same length as the longer input; zero-padding is implicit.
 */
export function andNot(a: Uint32Array, b: Uint32Array): Uint32Array {
	const len = Math.max(a.length, b.length);
	const out = new Uint32Array(len);
	for (let i = 0; i < len; i++) {
		out[i] = (a[i] ?? 0) & ~(b[i] ?? 0);
	}
	return out;
}

/**
 * Count the number of set bits (population count) in the bitset.
 *
 * This is useful for estimating the cardinality of the represented set without iterating.
 */
export function countBits(bits: Uint32Array): number {
	let count = 0;
	bits.forEach((word) => {
		count += popcount32(word);
	});
	return count;
}

/**
 * Visit every set bit index in ascending order without materializing an array.
 *
 * Used by streaming readers over record-id masks: the mask names the records,
 * the callback decodes and releases each record one at a time (§2.6 step 6).
 */
export function forEachSetBit(bits: Uint32Array, visit: (index: number) => void): void {
	for (let word = 0; word < bits.length; word += 1) {
		let value = bits[word] ?? 0;
		while (value !== 0) {
			const low = value & -value;
			const bit = 31 - Math.clz32(low);
			visit((word << 5) + bit);
			value &= value - 1;
		}
	}
}

// Helper: population count for a 32-bit word (Hamming weight).
function popcount32(x: number): number {
	// Classic bit-twiddling algorithm: http://bits.stephan-brumm.de/popcount.html
	x = x - ((x >> 1) & 0x55555555);
	x = (x & 0x33333333) + ((x >> 2) & 0x33333333);
	x = (x + (x >> 4)) & 0x0f0f0f0f;
	x = x + (x >> 8);
	x = x + (x >> 16);
	return x & 0x3f;
}

/**
 * Serialize a bitset to bytes (little-endian Uint32 words).
 *
 * The length in bits is NOT stored; the caller must know it or pass it separately.
 */
export function serializeBitSet(bits: Uint32Array): Uint8Array {
	const out = new Uint8Array(bits.buffer, bits.byteOffset, bits.byteLength);
	return out;
}

/**
 * Deserialize a bitset from bytes (little-endian Uint32 words) and a known bit length.
 *
 * The resulting `Uint32Array` is a view over the input bytes; no copy occurs.
 */
export function deserializeBitSet(bytes: Uint8Array, nBits: number): Uint32Array {
	if (bytes.byteLength % 4 !== 0) {
		throw new RangeError("BitSet serialization: byte length must be a multiple of 4");
	}
	const wordCount = Math.ceil(nBits / 32);
	if (bytes.byteLength < wordCount * 4) {
		throw new RangeError(`BitSet deserialization: input too short for ${nBits} bits`);
	}
	return new Uint32Array(bytes.buffer, bytes.byteOffset, wordCount);
}