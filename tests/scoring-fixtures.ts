// ── CONFIGS AND OBSERVATIONS FOR THE PER-CATEGORY TESTS ─────────────────────
//
// These configs hold one unit rule per category, so a category's mass is
// exactly its number of valid observations and every number in the tests can be
// counted by hand.

import { checkConfig } from "@md-code/utils/evidence";
import type { ScoringConfig, Vocabulary } from "@md-code/utils/evidence";
import type { Observation } from "@md-code/utils/evidence/scoring";

/** The rule every category of these configs holds. */
const RULE = { scoreWeight: 1, evidenceWeight: 1 };

/** The confidence numbers these configs share: alpha and beta 1, decay one half. */
const CONFIDENCE = { alpha: 1, beta: 1, penaltyExponent: 1, decay: 0.5 };

/** A config whose categories all hold the same unit rule; only `m` is the caller's. */
const configOf = (weights: Record<string, number>, m: number, threshold = 0.5): ScoringConfig => {
	const names = Object.keys(weights);
	const rules = Object.fromEntries(names.map((name) => [name, ["r"]]));
	const categories = Object.fromEntries(names.map((name) => [name, { weight: weights[name], rules: { r: RULE } }]));
	const vocabulary: Vocabulary = { categories: names, rules };

	return checkConfig({ categories, confidence: { ...CONFIDENCE, m }, threshold }, vocabulary);
};

/** One unit-rule observation of `category`. */
const observed = (category: string, state: Observation["state"], extra: Partial<Observation> = {}): Observation => ({
	category,
	rule: "r",
	state,
	...extra,
});

/** One match in `a` and twenty ungrouped matches in `b`. */
const lopsided = (): Observation[] => [
	observed("a", "match", { x: 1 }),
	...Array.from({ length: 20 }, (_, index) => observed("b", "match", { x: 1, correlationKey: `k${index}` })),
];

export { configOf, lopsided, observed };
