// The single entry of `@md-code/utils/csr`: the two CSR views, the dense bitset they
// filter with, the prefix join over their sorted keys, and the stream-1 blob codec.
//
// Everything here is pure: no database driver, no parser, no domain names. The
// bitset and prefix join are the mask algebra the index pushdown runs (§4.1); the
// blob codec is `encodeBlobZstd`, the document's own name for the stream-1 write
// (§2.4/§2.6).
export type { EdgeCsrParts, EdgeCsrView } from "./edge-csr";
export { buildEdgeCsrView, decomposeEdgeCsrView, deserializeEdgeCsrView, serializeEdgeCsrView } from "./edge-csr";

export type { PostingCsrParts, PostingCsrView } from "./posting-csr";
export { buildPostingCsrView, decomposePostingCsrView, deserializePostingCsrView, postingRecordIds, serializePostingCsrView } from "./posting-csr";

export { and, andNot, clearBit, countBits, createBitSet, deserializeBitSet, forEachSetBit, getBit, or, serializeBitSet, setBit } from "./bitset";

export type { DerivedPostingEntry } from "./derived-postings";
export { withDerivedPostings } from "./derived-postings";

export type { PairSelectionOptions, SelectedPair } from "./pair-selection";
export { pairsFromIndex } from "./pair-selection";

export { DF_MAX_MIN, DF_MAX_SHARE, dfMaxOf, isStopKey } from "./stop-keys";

export { intersectByPrefix, joinByPrefix, lowerBound, postingsOf, prefixRange, upperBound } from "./prefix-join";

export type { ForwardEdge } from "./edge-walk";
export { edgesFrom, edgesInto, recordsOnNode, sharesTarget } from "./edge-walk";

export { decodeBlobZstd, encodeBlobZstd } from "./blob-codec";