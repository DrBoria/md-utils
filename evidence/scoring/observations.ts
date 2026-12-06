// ── WHAT AN OBSERVATION MAY SAY ─────────────────────────────────────────────
//
// One place decides which states carry a number, which state counts as an
// attempt, and where a rule's weights live. Every other module of the engine
// reads an observation through these answers, so the three of them cannot drift
// apart.

import type { Observation, RuleWeights, ScoringConfig } from "./types";

/** Every state the engine knows. */
const STATES: readonly string[] = ["match", "mismatch", "partial", "unavailable", "notApplicable"];

/** The states that are scored: they carry `x` and take part in the category score. */
const isScored = (state: string): boolean => state === "match" || state === "mismatch" || state === "partial";

/** `isScored` as a predicate over an observation, for filtering a list. */
const isScoredObservation = (observation: Observation): boolean => isScored(observation.state);

/** A number in [0, 1]. */
const isUnit = (value: number | undefined): boolean =>
	typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;

/** The weights of the rule an observation names, or a precise refusal. */
const ruleWeightsOf = (config: ScoringConfig, observation: Observation): RuleWeights => {
	const category = config.categories[observation.category];
	if (category === undefined) {
		throw new Error(
			`scoring observation: unknown category "${observation.category}" — expected one of: ${Object.keys(config.categories).join(", ")}`,
		);
	}
	const weights = category.rules[observation.rule];
	if (weights === undefined) {
		throw new Error(
			`scoring observation: unknown rule "${observation.rule}" in category "${observation.category}" — expected one of: ${Object.keys(category.rules).join(", ")}`,
		);
	}

	return weights;
};

/** Refuse a list the engine cannot read: every entry must name a known rule and carry a valid `x`. */
const validateObservations = (observations: readonly Observation[], config: ScoringConfig): void => {
	observations.forEach((observation, order) => {
		ruleWeightsOf(config, observation);
		if (!STATES.includes(observation.state)) {
			throw new Error(
				`scoring observation: observation #${order} has unknown state "${String(observation.state)}" — expected one of: ${STATES.join(", ")}`,
			);
		}
		if (isScored(observation.state) && !isUnit(observation.x)) {
			throw new Error(
				`scoring observation: observation #${order} is "${observation.state}" without a valid x — expected a finite number in [0, 1]`,
			);
		}
	});
};

export { isScored, isScoredObservation, ruleWeightsOf, validateObservations };
