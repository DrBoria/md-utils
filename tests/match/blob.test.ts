// packages/utils/tests/match/blob.test.ts — the match-blob codec's cache
// contract (§3.2 «Свежесть места», rule 3). The match cache stores one pair's
// observation list; the blob is its byte form. Two things the cache must NOT
// read:
//
// 1. a blob whose `match`/`mismatch` observation carries no place (line) — it
//    was written before the place existed, so its pair cannot be trusted;
// 2. a blob that is not an array of observations at all.

import { describe, expect, it } from "vitest";

import { encodeBlobZstd } from "@md-code/utils/csr";
import type { Observation } from "@md-code/utils/evidence/scoring/types";
import { decodeMatchBlob, encodeMatchBlob } from "@md-code/utils/match/blob";

const withPlace = (category: string, state: Observation["state"]): Observation => ({
	category,
	rule: `${category}:rule`,
	state,
	x: 1,
	at: 7,
	correlationKey: "key-1",
	a: { line: 4, column: 2 },
	...(state === "match" ? { b: { line: 9, column: 0 } } : {}),
});

describe("decodeMatchBlob: place requirement", () => {
	it("round-trips a list whose match/mismatch observations carry places", () => {
		const observations: readonly Observation[] = [
			withPlace("structure", "match"),
			withPlace("structure", "mismatch"),
		];
		const blob = encodeMatchBlob(observations);
		const decoded = decodeMatchBlob(blob);
		expect(decoded).not.toBeNull();
		expect(decoded).toHaveLength(2);
		expect(decoded?.[0]?.a).toEqual({ line: 4, column: 2 });
		expect(decoded?.[0]?.b).toEqual({ line: 9, column: 0 });
		expect(decoded?.[1]?.a).toEqual({ line: 4, column: 2 });
	});

	it("rejects an observation written the old five-field way: no a/b places", () => {
		const legacy: readonly Observation[] = [
			{ category: "structure", rule: "structure:stepKind", state: "match", x: 1, at: 3 },
		];
		// The encoder is unchanged (§5.0: places travel inside the same list),
		// so the five-field form still encodes — and the decoder must refuse it.
		const decoded = decodeMatchBlob(encodeBlobZstd(legacy));
		expect(decoded).toBeNull();
	});

	it("rejects a match without b even when a is present", () => {
		const half: readonly Observation[] = [
			{ category: "ast", rule: "ast:operator", state: "match", x: 1, a: { line: 2 } },
		];
		expect(decodeMatchBlob(encodeBlobZstd(half))).toBeNull();
	});

	it("keeps a mismatch with only a: the element is on one side", () => {
		const surplus: readonly Observation[] = [
			{ category: "ast", rule: "ast:operator", state: "mismatch", x: 0, a: { line: 5 } },
		];
		const decoded = decodeMatchBlob(encodeBlobZstd(surplus));
		expect(decoded).not.toBeNull();
		expect(decoded?.[0]?.b).toBeUndefined();
	});

	it("keeps unavailable/notApplicable observations placeless", () => {
		const notScored: readonly Observation[] = [
			{ category: "values", rule: "values:setMember", state: "unavailable" },
			{ category: "inheritance", rule: "inheritance:ancestor", state: "notApplicable" },
		];
		const decoded = decodeMatchBlob(encodeBlobZstd(notScored));
		expect(decoded).not.toBeNull();
		expect(decoded?.[0]?.a).toBeUndefined();
	});

	it("rejects a blob that is not an array", () => {
		expect(decodeMatchBlob(encodeBlobZstd({ category: "structure", state: "match" }))).toBeNull();
		expect(decodeMatchBlob(encodeBlobZstd("not an observation list"))).toBeNull();
		expect(decodeMatchBlob(encodeBlobZstd(42))).toBeNull();
	});
});
