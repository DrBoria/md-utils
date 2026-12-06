// ── THE CONFIG CHECK ────────────────────────────────────────────────────────
//
// A config is written by a caller, so every name and every number in it is
// checked against the vocabulary the caller also supplies. An unknown key is a
// mistake, never a field from the future: the copy that comes out is frozen and
// holds exactly the fields the engine reads.

import type { CategoryConf, ConfidenceConf, RuleWeights, ScoringConfig, Vocabulary } from "./types";

const TOP_KEYS = ["categories", "confidence", "threshold"];
const CATEGORY_KEYS = ["weight", "rules"];
const RULE_KEYS = ["scoreWeight", "evidenceWeight"];
const CONFIDENCE_KEYS = ["alpha", "beta", "m", "penaltyExponent", "decay"];

/** Refuse the config with one sentence: what is wrong, and what was expected. */
const fail: (what: string, expected: string) => never = (what, expected) => {
	throw new Error(`scoring config: ${what} — expected ${expected}`);
};

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	const prototype: unknown = Object.getPrototypeOf(value);

	return prototype === Object.prototype || prototype === null;
};

/** One finite number read from `source[key]`, or a precise refusal. */
const numberAt = (source: Record<string, unknown>, key: string): number => {
	const value = source[key];
	if (typeof value !== "number" || !Number.isFinite(value)) fail(`${key} is not a finite number`, "a finite number");

	return value;
};

/** Every key must be one of `allowed`. */
const assertKeys = (source: Record<string, unknown>, allowed: readonly string[], where: string): void => {
	for (const key of Object.keys(source)) {
		if (!allowed.includes(key)) fail(`unknown key "${key}" in ${where}`, `one of: ${allowed.join(", ")}`);
	}
};

/** Every entry as a string, or `null` when anything else is in the list. */
const stringsOf = (value: unknown): readonly string[] | null => {
	if (!Array.isArray(value)) return null;
	const entries: readonly unknown[] = value;
	const strings: string[] = [];
	for (const entry of entries) {
		if (typeof entry !== "string") return null;
		strings.push(entry);
	}

	return strings;
};

/** The rules the vocabulary allows in one category; a missing list is a vocabulary mistake. */
const vocabularyRules = (vocabulary: Vocabulary, category: string): readonly string[] => {
	const listed = stringsOf(vocabulary.rules[category]);
	if (listed === null || listed.length === 0) {
		fail(`vocabulary category "${category}" lists no rules`, "a non-empty list of rule ids");
	}

	return listed;
};

const readRule = (id: string, raw: unknown, category: string): RuleWeights => {
	const where = `rule "${id}" of category "${category}"`;
	if (!isPlainObject(raw)) fail(`${where} is not an object`, "an object with scoreWeight and evidenceWeight");
	assertKeys(raw, RULE_KEYS, where);
	const scoreWeight = numberAt(raw, "scoreWeight");
	const evidenceWeight = numberAt(raw, "evidenceWeight");
	if (scoreWeight < 0) fail(`${where} has a negative scoreWeight`, "a finite number ≥ 0");
	if (evidenceWeight < 0) fail(`${where} has a negative evidenceWeight`, "a finite number ≥ 0");

	return Object.freeze({ scoreWeight, evidenceWeight });
};

const readCategory = (id: string, raw: unknown, vocabulary: Vocabulary): CategoryConf => {
	const where = `category "${id}"`;
	if (!isPlainObject(raw)) fail(`${where} is not an object`, "an object with weight and rules");
	assertKeys(raw, CATEGORY_KEYS, where);
	const weight = numberAt(raw, "weight");
	const allowed = vocabularyRules(vocabulary, id);
	const rawRules = raw.rules;
	if (!isPlainObject(rawRules)) fail(`${where} has no rules object`, "an object keyed by rule id");
	const rules: Record<string, RuleWeights> = {};
	for (const ruleId of Object.keys(rawRules)) {
		if (!allowed.includes(ruleId)) fail(`unknown rule "${ruleId}" in category "${id}"`, `one of: ${allowed.join(", ")}`);
		rules[ruleId] = readRule(ruleId, rawRules[ruleId], id);
	}

	return Object.freeze({ weight, rules: Object.freeze(rules) });
};

const readConfidence = (raw: unknown): ConfidenceConf => {
	if (!isPlainObject(raw)) fail("confidence is not an object", "an object with alpha, beta, m, penaltyExponent, decay");
	assertKeys(raw, CONFIDENCE_KEYS, "confidence");
	const alpha = numberAt(raw, "alpha");
	const beta = numberAt(raw, "beta");
	const m = numberAt(raw, "m");
	const penaltyExponent = numberAt(raw, "penaltyExponent");
	const decay = numberAt(raw, "decay");
	if (alpha <= 0) fail("confidence.alpha is not positive", "a finite number > 0");
	if (beta <= 0) fail("confidence.beta is not positive", "a finite number > 0");
	if (m < 0) fail("confidence.m is negative", "a finite number ≥ 0");
	if (penaltyExponent <= 0) fail("confidence.penaltyExponent is not positive", "a finite number > 0");
	if (decay < 0 || decay > 1) fail("confidence.decay is outside [0, 1]", "a finite number in [0, 1]");

	return Object.freeze({ alpha, beta, m, penaltyExponent, decay });
};

/** The validated, frozen copy of a caller's config. */
const checkConfig = (config: unknown, vocabulary: Vocabulary): ScoringConfig => {
	for (const id of vocabulary.categories) vocabularyRules(vocabulary, id);
	if (!isPlainObject(config)) fail("the config is not a plain object", "an object with categories, confidence and threshold");
	assertKeys(config, TOP_KEYS, "the config");
	const rawCategories = config.categories;
	if (!isPlainObject(rawCategories)) fail("categories is not an object", "an object keyed by category id");
	const categories: Record<string, CategoryConf> = {};
	for (const id of Object.keys(rawCategories)) {
		if (!vocabulary.categories.includes(id)) fail(`unknown category "${id}"`, `one of: ${vocabulary.categories.join(", ")}`);
		categories[id] = readCategory(id, rawCategories[id], vocabulary);
	}
	const threshold = numberAt(config, "threshold");
	if (threshold < 0 || threshold > 1) fail("threshold is outside [0, 1]", "a finite number in [0, 1]");

	return Object.freeze({ categories: Object.freeze(categories), confidence: readConfidence(config.confidence), threshold });
};

export { checkConfig };
