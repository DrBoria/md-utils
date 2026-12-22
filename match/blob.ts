// packages/utils/match/blob.ts — the shared match-blob codec: one list of
// observations in, one compressed blob out, and the reverse.
//
// The observation is the ONLY shape the scoring engine reads (see
// `@md-code/utils/evidence/scoring`), and the match cache stores exactly that
// list under a pair. The codec itself is domain-blind: it knows nothing about
// what a category, a rule or a state MEANS, it only moves the engine's own
// `Observation` type across the byte boundary.
//
// The bytes are produced by `encodeBlobZstd` / read by `decodeBlobZstd`
// (`@md-code/utils/csr`, msgpackr + zstd level 1) — the same pair stream 1
// uses, so a match blob is the exact inverse of the write. No JSON in the path.

import { decodeBlobZstd, encodeBlobZstd } from "../csr/blob-codec";
import type { Observation } from "../evidence/scoring/types";

/**
 * Encode one pair's match: the observations the matchers carried out, as the
 * bytes the match cache holds (`match_cache.match_blob`,
 * `SagaOutput.matchesDelta[].payload`).
 */
const encodeMatchBlob = (observations: readonly Observation[]): Uint8Array => encodeBlobZstd(observations);

/**
 * Decode one pair's match: the blob back to the observations the matchers
 * wrote, or `null` when the blob is not usable. A blob is usable only when it
 * holds an array and EVERY `match`/`mismatch` observation carries a place
 * (§3.2 rule 3: the place lives inside the blob, and a `match`/`mismatch`
 * without one is a stale blob from before the place — it must NOT be read).
 * §5.0: a `match` carries both sides; a `mismatch` carries the ONE side its
 * element is on — either side's place satisfies the check, no side does not.
 */
const decodeMatchBlob = (blob: Uint8Array): readonly Observation[] | null => {
	const decoded = decodeBlobZstd(blob);
	if (!Array.isArray(decoded)) return null;
	const observations = decoded as readonly Observation[];
	for (const observation of observations) {
		if (observation.state !== "match" && observation.state !== "mismatch") continue;
		// §5.0: a match carries BOTH sides; a mismatch carries the ONE side its
		// element is on (`a` or `b`) — either side is a place, neither is not.
		if (observation.a === undefined && observation.b === undefined) return null;
		if (observation.state === "match" && observation.b === undefined) return null;
	}

	return observations;
};

export { decodeMatchBlob, encodeMatchBlob };
