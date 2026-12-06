// ── HOW MUCH EVIDENCE, AND HOW SURE ─────────────────────────────────────────
//
// Volume: every valid observation is worth its rule's evidence weight; the k-th
// one in the same decay group is worth `decay^k` of that, because repeated
// agreement inside one group is one habit, not k pieces. An observation without
// a correlation key is a group of its own.
//
// Confidence: how much of the attempts were valid (validity), and how much
// volume there is against `m` (volume). Both are plain numbers the caller
// states; nothing here has a default.
//
// Both pieces read ONE list at a time, so a caller that inspects one category
// gets that category's own volume and confidence from the same arithmetic.

import { isScoredObservation, ruleWeightsOf } from "./observations";
import type { ConfidenceConf, ConfidenceResult, MassItem, MassResult, Observation, ScoringConfig } from "./types";

/** One valid observation, placed in its decay group. */
interface Placed {
	readonly observation: Observation;
	readonly order: number;
	readonly group: string;
}

/** The group an observation decays inside: its rule plus its key, or nobody else. */
const groupOf = (observation: Observation, order: number): string =>
	observation.correlationKey === undefined
		? `\u0001${order}`
		: `${observation.rule}\u0000${observation.correlationKey}`;

/** The valid observations in `at` order, original order breaking a tie. */
const placedOf = (observations: readonly Observation[]): readonly Placed[] =>
	observations
		.map((observation, order) => ({ observation, order, group: groupOf(observation, order) }))
		.filter((placed) => isScoredObservation(placed.observation))
		.sort((left, right) => (left.observation.at ?? 0) - (right.observation.at ?? 0) || left.order - right.order);

/** How one observation is weighed as volume; the engine reads it from the config. */
type EvidenceWeightOf = (observation: Observation) => number;

/** The weight of a list whose caller stated none: every valid observation is one unit. */
const unitWeight: EvidenceWeightOf = () => 1;

/** The decayed volume of a list, weighed by `evidenceWeightOf`. */
const massOf = (
	decay: number,
	observations: readonly Observation[],
	evidenceWeightOf: EvidenceWeightOf = unitWeight,
): MassResult => {
	const seen = new Map<string, number>();
	const items: MassItem[] = [];
	let value = 0;
	for (const placed of placedOf(observations)) {
		const index = seen.get(placed.group) ?? 0;
		seen.set(placed.group, index + 1);
		const { category, rule, state } = placed.observation;
		const evidenceWeight = evidenceWeightOf(placed.observation);
		const factor = Math.pow(decay, index);
		const contribution = evidenceWeight * factor;
		value += contribution;
		items.push(Object.freeze({ category, rule, state, evidenceWeight, index, factor, contribution }));
	}

	return Object.freeze({ value, items: Object.freeze(items) });
};

/** The volume one observation carries in `config`. */
const weightOf = (config: ScoringConfig): EvidenceWeightOf => (observation) =>
	ruleWeightsOf(config, observation).evidenceWeight;

/** The decayed volume of the valid observations. */
const mass = (config: ScoringConfig, observations: readonly Observation[]): MassResult =>
	massOf(config.confidence.decay, observations, weightOf(config));

/** The confidence of a list, over a volume the caller may already have computed. */
const confidenceOfList = (
	conf: ConfidenceConf,
	observations: readonly Observation[],
	massValue?: number,
	evidenceWeightOf: EvidenceWeightOf = unitWeight,
): ConfidenceResult => {
	const { alpha, beta, m, penaltyExponent, decay } = conf;
	const volumeValue = massValue ?? massOf(decay, observations, evidenceWeightOf).value;
	const n = observations.filter((observation) => observation.state !== "notApplicable").length;
	const k = observations.filter(isScoredObservation).length;
	const validity = (alpha + k) / (alpha + beta + n);
	const volume = m === 0 ? 1 : Math.pow(volumeValue / (volumeValue + m), penaltyExponent);
	const value = n === 0 ? 0 : validity * volume;

	return Object.freeze({ value, validity, volume, n, k });
};

/** Confidence over an already computed volume, so one run computes the volume once. */
const confidenceOf = (config: ScoringConfig, observations: readonly Observation[], massValue: number): ConfidenceResult =>
	confidenceOfList(config.confidence, observations, massValue, weightOf(config));

/** The confidence of a list of observations. */
const confidence = (config: ScoringConfig, observations: readonly Observation[]): ConfidenceResult =>
	confidenceOfList(config.confidence, observations, undefined, weightOf(config));

export { confidence, confidenceOf, confidenceOfList, mass, massOf };
