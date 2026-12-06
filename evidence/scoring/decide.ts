// ── THE VERDICT ─────────────────────────────────────────────────────────────
//
// Every category is damped by its OWN evidence (see `category.ts`), and the
// score of the pair is simply the sum of those damped category scores — no
// second, pair-wide factor. The fields the caller sees are the sums and the
// weight-averaged means over the categories. The observations are validated
// first, so an unknown name never reaches the arithmetic.

import { similarity } from "./category";
import { validateObservations } from "./observations";
import type { CategoryScore, Decision, Observation, ScoringConfig } from "./types";

/** The sum of a list of numbers. */
const sumOf = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The validity a category's own observations produced. */
const validityOf = (category: CategoryScore, alpha: number, beta: number): number =>
	category.n === 0 ? 0 : (alpha + category.k) / (alpha + beta + category.n);

/** Per-category evidence, summed into the pair's numbers, and the verdict. */
const decide = (config: ScoringConfig, observations: readonly Observation[]): Decision => {
	validateObservations(observations, config);
	const alike = similarity(config, observations);
	const categories = alike.categories;
	const { alpha, beta } = config.confidence;
	const weighted = categories.filter((category) => category.weight > 0);
	const weightTotal = sumOf(weighted.map((category) => category.weight));
	const mass = sumOf(categories.map((category) => category.mass));
	const n = sumOf(categories.map((category) => category.n));
	const k = sumOf(categories.map((category) => category.k));
	const validity =
		n === 0 ? 0 : sumOf(categories.map((category) => validityOf(category, alpha, beta) * category.n)) / n;
	const volume =
		weightTotal === 0 ? 0 : sumOf(weighted.map((category) => category.weight * category.volume)) / weightTotal;
	const confidence =
		weightTotal === 0 ? 0 : sumOf(weighted.map((category) => category.weight * category.confidence)) / weightTotal;

	return Object.freeze({
		similarity: alike.score,
		categories,
		mass,
		n,
		k,
		validity,
		volume,
		confidence,
		score: alike.score,
		threshold: config.threshold,
		match: alike.score >= config.threshold,
	});
};

export { decide };
