// ── ONE CATEGORY, AND THE SUM OVER ALL OF THEM ──────────────────────────────
//
// A category's raw score is the score-weighted mean of its valid observations;
// an observation that could not be compared is not in the mean at all. That raw
// score is then damped by the category's OWN evidence: its volume against `m`
// and its validity, both read from its own observations alone. The overall
// similarity is the configured weighted sum of those damped scores: a category
// with nothing valid contributes its weight times zero, and no weight is
// renormalised, so a config's numbers always mean the same thing.

import { confidenceOfList, massOf } from "./mass";
import { isScored, ruleWeightsOf } from "./observations";
import type { CategoryScore, Observation, ScoredItem, ScoringConfig, SimilarityResult } from "./types";

/** One category reduced to its score and the observations that produced it. */
const scoreCategory = (observations: readonly Observation[], categoryId: string, config: ScoringConfig): CategoryScore => {
	const category = config.categories[categoryId];
	if (category === undefined) {
		throw new Error(`scoring category: unknown category "${categoryId}" — expected one of: ${Object.keys(config.categories).join(", ")}`);
	}
	const own = observations.filter((observation) => observation.category === categoryId);
	const items: ScoredItem[] = [];
	let weighted = 0;
	let scoreWeightTotal = 0;
	for (const observation of own) {
		if (!isScored(observation.state)) continue;
		const scoreWeight = ruleWeightsOf(config, observation).scoreWeight;
		const x = observation.x ?? 0;
		const contribution = scoreWeight * x;
		weighted += contribution;
		scoreWeightTotal += scoreWeight;
		items.push(Object.freeze({ rule: observation.rule, state: observation.state, x, scoreWeight, contribution }));
	}
	const raw = scoreWeightTotal === 0 ? 0 : weighted / scoreWeightTotal;
	const evidence = massOf(
		config.confidence.decay,
		own,
		(observation) => ruleWeightsOf(config, observation).evidenceWeight,
	);
	const certainty = confidenceOfList(config.confidence, own, evidence.value);

	return Object.freeze({
		id: categoryId,
		weight: category.weight,
		score: raw * certainty.value,
		scoreWeightTotal,
		mass: evidence.value,
		n: certainty.n,
		k: certainty.k,
		confidence: certainty.value,
		volume: certainty.volume,
		items: Object.freeze(items),
	});
};

/** The weighted sum of every category's damped score, in config order. */
const similarity = (config: ScoringConfig, observations: readonly Observation[]): SimilarityResult => {
	const categories = Object.keys(config.categories).map((id) => scoreCategory(observations, id, config));
	const score = categories.reduce((total, category) => total + category.weight * category.score, 0);

	return Object.freeze({ score, categories: Object.freeze(categories) });
};

/**
 * The category whose weighted score contributes most to the similarity: the
 * top contribution is `weight * score`; a tie keeps the first key in map order
 * and an empty map gives `""`.
 */
const leadingCategory = (
	scores: Readonly<Record<string, number>>,
	weights: Readonly<Record<string, number>>,
): string => {
	let best = "";
	let bestContribution = 0;
	let first = true;
	for (const [id, score] of Object.entries(scores)) {
		const value = Number.isFinite(score) ? score : 0;
		const contribution = (weights[id] ?? 0) * value;
		if (first || contribution > bestContribution) {
			best = id;
			bestContribution = contribution;
			first = false;
		}
	}

	return best;
};

export { leadingCategory, scoreCategory, similarity };
