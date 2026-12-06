import { describe, expect, it } from "vitest";

import { checkConfig, confidence, decide, mass, scoreCategory, similarity } from "@md-code/utils/evidence";
import type { ScoringConfig, Vocabulary } from "@md-code/utils/evidence";

import { configOf, lopsided, observed } from "./scoring-fixtures";

// The engine's observation shape, read from the signature: the package-level
// `Observation` name belongs to the older evidence arithmetic.
type Observed = Parameters<typeof scoreCategory>[0][number];

const VOCABULARY: Vocabulary = { categories: ["structure"], rules: { structure: ["if", "const"] } };

const configFor = (m: number, penaltyExponent = 1, decay = 1, threshold = 0.3): ScoringConfig =>
	checkConfig(
		{
			categories: {
				structure: {
					weight: 1,
					rules: { if: { scoreWeight: 5, evidenceWeight: 5 }, const: { scoreWeight: 1, evidenceWeight: 1 } },
				},
			},
			confidence: { alpha: 1, beta: 1, m, penaltyExponent, decay },
			threshold,
		},
		VOCABULARY,
	);

const compare = (rule: string, state: Observed["state"], extra: Partial<Observed> = {}): Observed => ({
	category: "structure",
	rule,
	state,
	...extra,
});

const repeats = (count: number, rule: string, state: Observed["state"], extra: Partial<Observed> = {}): Observed[] =>
	Array.from({ length: count }, () => compare(rule, state, extra));

describe("scoreCategory", () => {
	it("weights every valid observation by its scoreWeight", () => {
		const observations = [...repeats(2, "if", "match", { x: 1 }), ...repeats(2, "const", "mismatch", { x: 0 })];

		// raw = (2 × 5 × 1 + 2 × 1 × 0) / 12 = 5/6; validity = (1 + 4) / (1 + 1 + 4) = 5/6;
		// mass = 2 × 5 + 2 × 1 = 12; volume = 12 / (12 + 10) = 6/11;
		// score = raw × validity × volume = (5/6) × (5/6) × (6/11) = 25/66.
		expect(scoreCategory(observations, "structure", configFor(10)).score).toBeCloseTo(0.3787878787878788, 12);
	});
});

describe("similarity", () => {
	it("sums configured weights over every category, with no renormalisation", () => {
		const names = ["a", "b", "c", "d", "e", "f"];
		const vocabulary: Vocabulary = { categories: names, rules: { a: ["r"], b: ["r"], c: ["r"], d: ["r"], e: ["r"], f: ["r"] } };
		const weights = [0.4, 0.15, 0.15, 0.1, 0.1, 0.1];
		const categories = Object.fromEntries(names.map((name, index) => [name, { weight: weights[index], rules: { r: { scoreWeight: 1, evidenceWeight: 1 } } }]));
		const config = checkConfig({ categories, confidence: { alpha: 1, beta: 1, m: 10, penaltyExponent: 1, decay: 1 }, threshold: 0.3 }, vocabulary);
		const observations: Observed[] = [
			{ category: "a", rule: "r", state: "match", x: 1 },
			{ category: "b", rule: "r", state: "mismatch", x: 0 },
			{ category: "c", rule: "r", state: "match", x: 0.5 },
			{ category: "d", rule: "r", state: "mismatch", x: 0 },
			{ category: "e", rule: "r", state: "match", x: 1 },
			{ category: "f", rule: "r", state: "mismatch", x: 0 },
		];

		// Each category holds one observation: validity 2/3, volume 1/11, confidence 2/33.
		// 0.4 × (2/33) + 0.15 × 0.5 × (2/33) + 0.1 × (2/33) = 1.15/33.
		expect(similarity(config, observations).score).toBeCloseTo(0.03484848484848485, 12);
	});
});

describe("confidence", () => {
	it("turns volume into a factor with a penalty exponent of 1", () => {
		expect(confidence(configFor(10), repeats(3, "if", "match", { x: 1 })).value).toBeCloseTo(0.48, 12);
		expect(confidence(configFor(5), repeats(3, "if", "match", { x: 1 })).value).toBeCloseTo(0.6, 12);
		expect(confidence(configFor(10), repeats(3, "const", "match", { x: 1 })).value).toBe(0.18461538461538463);
		expect(confidence(configFor(5), repeats(3, "const", "match", { x: 1 })).value).toBeCloseTo(0.3, 12);
	});

	it("raises the volume ratio to the penalty exponent", () => {
		// 0.8 × (15 / 65) ^ 1.5 and 0.8 × (3 / 53) ^ 1.5 — the exact values of the formula.
		expect(confidence(configFor(50, 1.5), repeats(3, "if", "match", { x: 1 })).value).toBeCloseTo(0.08868636210743289, 12);
		expect(confidence(configFor(50, 1.5), repeats(3, "const", "match", { x: 1 })).value).toBeCloseTo(0.010773530975793658, 12);
	});

	it("counts a mismatch as an attempt and as valid evidence, though it adds no similarity", () => {
		const decision = decide(configFor(10), [compare("if", "match", { x: 1 }), compare("if", "mismatch", { x: 0 })]);

		// raw = 0.5; validity = (1 + 2) / (1 + 1 + 2) = 0.75; mass = 10; volume = 10/20 = 0.5;
		// similarity = raw × validity × volume = 0.5 × 0.75 × 0.5 = 0.1875.
		expect(decision.similarity).toBe(0.1875);
		expect(decision.n).toBe(2);
		expect(decision.k).toBe(2);
		expect(decision.mass).toBe(10);
	});

	it("counts an unavailable observation as an attempt only", () => {
		const observations = [...repeats(3, "if", "match", { x: 1 }), ...repeats(2, "if", "unavailable")];
		const result = confidence(configFor(10), observations);

		expect(result.n).toBe(5);
		expect(result.k).toBe(3);
		expect(mass(configFor(10), observations).value).toBe(15);
		expect(result.validity).toBeCloseTo(4 / 7, 12);
	});

	it("ignores notApplicable everywhere", () => {
		const skipped = [...repeats(3, "if", "match", { x: 1 }), ...repeats(5, "if", "notApplicable")];

		expect(confidence(configFor(10), skipped).value).toBeCloseTo(confidence(configFor(10), repeats(3, "if", "match", { x: 1 })).value, 12);
		expect(confidence(configFor(10), skipped).n).toBe(3);
	});

	it("switches the penalty off when m is 0", () => {
		expect(confidence(configFor(0), repeats(3, "if", "match", { x: 1 })).volume).toBe(1);
	});

	it("is exactly 0 without observations", () => {
		const config = configFor(10);

		expect(confidence(config, []).value).toBe(0);
		expect(similarity(config, []).score).toBe(0);
		expect(decide(config, []).match).toBe(false);
	});
});

describe("mass", () => {
	it("decays inside one group and keeps groups apart", () => {
		const oneGroup = [0, 1, 2].map((at) => compare("if", "match", { x: 1, at, correlationKey: "g" }));
		const ownKeys = oneGroup.map((observation) => ({ ...observation, correlationKey: `g${observation.at}` }));
		const twoRules = [compare("if", "match", { x: 1, correlationKey: "g" }), compare("const", "match", { x: 1, correlationKey: "g" })];

		expect(mass(configFor(10, 1, 0.5), oneGroup).value).toBeCloseTo(8.75, 12);
		expect(mass(configFor(10, 1, 0.5), ownKeys).value).toBe(15);
		expect(mass(configFor(10, 1, 0.5), twoRules).value).toBe(6);
	});

	it("makes an observation without a key a group of its own", () => {
		expect(mass(configFor(10, 1, 0.5), repeats(3, "if", "match", { x: 1 })).value).toBe(15);
	});
});

describe("decide", () => {
	it("scores the damped categories against the threshold", () => {
		const one: Observed[] = [{ category: "structure", rule: "if", state: "match", x: 1 }];
		const low = decide(configFor(10, 1, 1, 0.1), one);
		const high = decide(configFor(10, 1, 1, 0.3), one);

		// One `if` match: validity 2/3, mass 5, volume 5/15 = 1/3, score 2/9.
		expect(low.similarity).toBeCloseTo(0.2222222222222222, 12);
		expect(low.score).toBeCloseTo(low.confidence, 12);
		expect(low.match).toBe(true);
		expect(high.match).toBe(false);
	});
});

describe("per-category penalty", () => {
	it("does not read one matching observation as 1.00", () => {
		// mass 1; validity (1 + 1) / (1 + 1 + 1) = 2/3; volume 1 / (1 + 3) = 0.25; score 1 × 2/3 × 0.25 = 1/6.
		const decision = decide(configOf({ a: 1 }, 3), [observed("a", "match", { x: 1 })]);
		expect(decision.categories[0].mass).toBe(1);
		expect(decision.categories[0].confidence).toBeCloseTo(0.16667, 4);
		expect(decision.score).toBeCloseTo(0.16667, 4);
		expect(decision.match).toBe(false);
	});

	it("penalises every category with its own evidence", () => {
		// a: 1 match → 2/3 × 1/4 = 1/6. b: 20 ungrouped matches → 21/22 × 20/23 = 210/253.
		// pair = 0.5 × 1/6 + 0.5 × 210/253 = 0.4983530961791831; the old pair-wide factor gave
		// similarity 1 × (22/23) × (21/24) = 0.8369565217391304.
		const decision = decide(configOf({ a: 0.5, b: 0.5 }, 3), lopsided());
		expect(decision.categories[0].score).toBeCloseTo(0.16666666666666666, 12);
		expect(decision.categories[1].score).toBeCloseTo(0.8300395256916996, 12);
		expect(decision.score).toBeCloseTo(0.4983530961791831, 12);
		expect(decision.score).not.toBeCloseTo(0.8369565217391304, 4);
	});

	it("counts a mismatch as evidence too", () => {
		// raw 0.5; validity (1 + 2) / (1 + 1 + 2) = 0.75; volume 2 / 5 = 0.4; score 0.5 × 0.75 × 0.4 = 0.15.
		const decision = decide(configOf({ a: 1 }, 3), [observed("a", "match", { x: 1 }), observed("a", "mismatch", { x: 0 })]);
		expect(decision.categories[0].mass).toBe(2);
		expect(decision.categories[0].score).toBeCloseTo(0.15, 12);
	});

	it("sums the pair fields over the categories", () => {
		// 21 scored observations in two categories: n = k = 21, mass = 1 + 20 = 21.
		const decision = decide(configOf({ a: 0.5, b: 0.5 }, 3), lopsided());
		expect(decision.n).toBe(21);
		expect(decision.k).toBe(21);
		expect(decision.mass).toBe(21);
	});

	it("switches the per-category penalty off when m is 0", () => {
		// volume 1; validity stays (1 + 1) / (1 + 1 + 1) = 2/3, so the score is 2/3.
		const decision = decide(configOf({ a: 1 }, 0), [observed("a", "match", { x: 1 })]);
		expect(decision.categories[0].volume).toBe(1);
		expect(decision.score).toBeCloseTo(0.6666666666666666, 12);
	});
});
