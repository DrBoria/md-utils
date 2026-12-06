import { describe, expect, it } from "vitest";

import { SCORING_VERSION } from "@md-code/utils/evidence/scoring";

describe("SCORING_VERSION", () => {
	it("states the arithmetic version the per-category penalty introduced", () => {
		expect(SCORING_VERSION).toBe(2);
	});
});
