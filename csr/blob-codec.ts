// packages/utils/csr/blob-codec.ts
// Stream 1's codec (`encodeBlobZstd`, §2.4/§2.6): one value in, one compressed
// blob out, and the reverse. The compression is `msgpackr` for the message and the
// built-in `zlib.zstdCompressSync(level=1)` for the bytes — the document's exact
// pair, at the document's exact level.
//
// `msgpackr` is an optional peer, loaded through `createRequire` on first use (the
// same lazy-peer pattern `fs/imports.ts` uses for `typescript`): a consumer that
// never touches stream-1 blobs never loads the encoder. `zlib` is a Node builtin,
// reached the same way; the typings of the zstd pair are declared locally because
// the package's `@types/node` predates them (the pair itself arrived in Node
// v22.15.0, §2.4).

import { createRequire } from "node:module";

/** The piece of `msgpackr` this codec uses; the rest of its surface is not ours. */
type MsgpackrModule = {
	readonly encode: (value: unknown) => Uint8Array;
	readonly decode: (bytes: Uint8Array) => unknown;
};

/** The piece of `node:zlib` this codec uses. */
type ZlibModule = {
	readonly zstdCompressSync: (data: Uint8Array, options?: { readonly level?: number }) => Uint8Array;
	readonly zstdDecompressSync: (data: Uint8Array) => Uint8Array;
};

const requireModule = createRequire(import.meta.url);

/** The msgpackr loader, called on first use and then cached. */
let msgpackr: MsgpackrModule | null = null;
const loadMsgpackr = (): MsgpackrModule => {
	if (msgpackr === null) {
		msgpackr = requireModule("msgpackr") as MsgpackrModule;
	}
	return msgpackr;
};

/** The zlib loader, called on first use and then cached. */
let zlib: ZlibModule | null = null;
const loadZlib = (): ZlibModule => {
	if (zlib === null) {
		zlib = requireModule("node:zlib") as ZlibModule;
	}
	return zlib;
};

/**
 * The compression level the document fixes for stream 1: level 1, not the maximum
 * (§2.6, step 3). Level 1 trades a little ratio for ~510 MB/s on compression (once
 * per record) and ~1550 MB/s on decompression (once per named record).
 */
const ZSTD_LEVEL = 1;

/**
 * Encode one stream-1 projection: `msgpackr` for the message, then `zstd` at level 1
 * for the bytes. This is the exact function the architecture document names
 * (`encodeBlobZstd`, §2.4/§2.6) and the exact pair it composes (`msgpackr` +
 * `zlib.zstdCompressSync(level=1)`).
 */
export function encodeBlobZstd(value: unknown): Uint8Array {
	const packed = loadMsgpackr().encode(value);
	const compressed = loadZlib().zstdCompressSync(packed, { level: ZSTD_LEVEL });
	// `zstdCompressSync` returns a slice of Node's shared Buffer pool; copy the
	// bytes into an exact-size array so a retained blob never pins a 64 KiB slab.
	const standalone = new Uint8Array(compressed.byteLength);
	standalone.set(compressed);
	return standalone;
}

/**
 * Decode one stream-1 blob: `zstd` decompression, then `msgpackr` decoding. The
 * inverse of `encodeBlobZstd`; the result is the value that went in, as `unknown`
 * (the caller narrows it — the codec does not know the projection's shape).
 */
export function decodeBlobZstd(blob: Uint8Array): unknown {
	const packed = loadZlib().zstdDecompressSync(blob);
	return loadMsgpackr().decode(packed);
}