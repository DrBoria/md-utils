// packages/utils/csr/stop-keys.ts
//
// Stop-word delisting over the posting dictionary (§2.1 / §2.2 "PostingCSR":
// `stopFlags: Uint8Array; // [featureCount], 1 = is_stop when df_count > DF_MAX`).
// Domain-blind: only counts, no product names.

/**
 * DF_MAX as a share of the namespace's record count: a key whose document
 * frequency (the number of records that carry it) is MORE THAN 50% of all
 * records is a stop key. A key held by exactly half is NOT a stop key
 * ("больше 50%" — strictly more).
 */
export const DF_MAX_SHARE = 0.5;

/**
 * Smallest absolute DF_MAX. A key can only be a stop key in a namespace large
 * enough for its block to be a quadratic product; in a tiny namespace (a
 * reference sheet, a two-file folder) a key present in every record is the
 * whole signal, not an ubiquitous word. The owner's number (2026-12-20): 50 —
 * the share rule governs from 100 records on; below that the bound is 50.
 */
export const DF_MAX_MIN = 50;

/**
 * DF_MAX for a namespace of `recordCount` records:
 * `max(DF_MAX_MIN, floor(DF_MAX_SHARE * recordCount))`.
 */
export function dfMaxOf(recordCount: number): number {
	if (!Number.isSafeInteger(recordCount) || recordCount < 0) {
		throw new RangeError(`dfMaxOf: recordCount must be a non-negative integer, got ${String(recordCount)}`);
	}

	return Math.max(DF_MAX_MIN, Math.floor(DF_MAX_SHARE * recordCount));
}

/** Is a key carried by `dfCount` records a stop key in a namespace of `recordCount` records? */
export function isStopKey(dfCount: number, recordCount: number): boolean {
	return dfCount > dfMaxOf(recordCount);
}
