// ── THE SCORING ENGINE ──────────────────────────────────────────────────────
//
// Plain data in, plain numbers out: a config of weighted categories, a list of
// observations, and the arithmetic that turns them into similarity, volume,
// confidence and one verdict. Every number is the caller's; every name comes
// from the caller's vocabulary.

export type {
	CategoryConf,
	CategoryScore,
	ConfidenceConf,
	ConfidenceResult,
	Decision,
	EvidenceState,
	MassItem,
	MassResult,
	Observation,
	Place,
	RuleWeights,
	ScoredItem,
	ScoringConfig,
	SimilarityResult,
	Vocabulary,
} from "./types";
export { SCORING_VERSION } from "./types";
export { checkConfig } from "./config";
export { validateObservations } from "./observations";
export { isScored, isScoredObservation, observed, placeOf, ruleWeightsOf } from "./observations";
export { leadingCategory, scoreCategory, similarity } from "./category";
export { confidence, confidenceOfList, mass, massOf } from "./mass";
export { decide } from "./decide";
