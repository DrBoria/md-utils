import { describe, expect, it } from "vitest";

import { checkConfig, validateObservations } from "@md-code/utils/evidence";
import type { Vocabulary } from "@md-code/utils/evidence";

const VOCABULARY: Vocabulary = { categories: ["structure"], rules: { structure: ["if"] } };

const RULE = { scoreWeight: 5, evidenceWeight: 5 };
const CONFIDENCE = { alpha: 1, beta: 1, m: 10, penaltyExponent: 1, decay: 1 };
const VALID = { categories: { structure: { weight: 1, rules: { if: RULE } } }, confidence: CONFIDENCE, threshold: 0.3 };

const refusal = /^scoring config:/;

describe("checkConfig", () => {
	it("returns a frozen copy of a valid config", () => {
		const config = checkConfig(VALID, VOCABULARY);

		expect(Object.isFrozen(config)).toBe(true);
		expect(Object.isFrozen(config.categories)).toBe(true);
		expect(Object.isFrozen(config.categories.structure)).toBe(true);
		expect(Object.isFrozen(config.categories.structure.rules.if)).toBe(true);
		expect(Object.isFrozen(config.confidence)).toBe(true);
	});

	it("refuses an unknown top-level key", () => {
		expect(() => checkConfig({ ...VALID, extra: 1 }, VOCABULARY)).toThrow(refusal);
	});

	it("refuses an unknown category", () => {
		const config = { ...VALID, categories: { ...VALID.categories, structre: { weight: 1, rules: {} } } };

		expect(() => checkConfig(config, VOCABULARY)).toThrow(/^scoring config: unknown category "structre" — expected one of: structure$/);
	});

	it("refuses an unknown rule", () => {
		const config = { ...VALID, categories: { structure: { ...VALID.categories.structure, rules: { nope: RULE } } } };

		expect(() => checkConfig(config, VOCABULARY)).toThrow(refusal);
	});

	it("refuses an unknown rule key", () => {
		const config = { ...VALID, categories: { structure: { ...VALID.categories.structure, rules: { if: { ...RULE, extra: 1 } } } } };

		expect(() => checkConfig(config, VOCABULARY)).toThrow(refusal);
	});

	it("refuses an unknown category key", () => {
		const config = { ...VALID, categories: { structure: { ...VALID.categories.structure, extra: 1 } } };

		expect(() => checkConfig(config, VOCABULARY)).toThrow(refusal);
	});

	it("refuses a non-positive alpha or beta", () => {
		expect(() => checkConfig({ ...VALID, confidence: { ...CONFIDENCE, alpha: 0 } }, VOCABULARY)).toThrow(refusal);
		expect(() => checkConfig({ ...VALID, confidence: { ...CONFIDENCE, beta: 0 } }, VOCABULARY)).toThrow(refusal);
	});

	it("refuses a negative m and a non-positive penalty exponent", () => {
		expect(() => checkConfig({ ...VALID, confidence: { ...CONFIDENCE, m: -1 } }, VOCABULARY)).toThrow(refusal);
		expect(() => checkConfig({ ...VALID, confidence: { ...CONFIDENCE, penaltyExponent: 0 } }, VOCABULARY)).toThrow(refusal);
	});

	it("refuses a decay outside [0, 1]", () => {
		expect(() => checkConfig({ ...VALID, confidence: { ...CONFIDENCE, decay: 1.5 } }, VOCABULARY)).toThrow(refusal);
	});

	it("refuses a threshold that is not a number in [0, 1]", () => {
		expect(() => checkConfig({ ...VALID, threshold: 1.5 }, VOCABULARY)).toThrow(refusal);
		expect(() => checkConfig({ ...VALID, threshold: "0.5" }, VOCABULARY)).toThrow(refusal);
	});

	it("refuses a negative score weight", () => {
		const config = { ...VALID, categories: { structure: { ...VALID.categories.structure, rules: { if: { ...RULE, scoreWeight: -1 } } } } };

		expect(() => checkConfig(config, VOCABULARY)).toThrow(refusal);
	});

	it("refuses a vocabulary category without rules", () => {
		const broken: Vocabulary = { categories: ["structure"], rules: {} };

		expect(() => checkConfig(VALID, broken)).toThrow(refusal);
	});
});

describe("validateObservations", () => {
	it("refuses an unknown rule", () => {
		const config = checkConfig(VALID, VOCABULARY);

		expect(() => validateObservations([{ category: "structure", rule: "nope", state: "match", x: 1 }], config)).toThrow(/unknown rule "nope"/);
	});

	it("refuses a match without x", () => {
		const config = checkConfig(VALID, VOCABULARY);

		expect(() => validateObservations([{ category: "structure", rule: "if", state: "match" }], config)).toThrow(/without a valid x/);
	});
});
