// ── THE SHAPE OF A SCORING CONFIG AND OF ONE OBSERVATION ────────────────────
//
// A config is plain data: categories of rules, the confidence numbers and one
// threshold. An observation is one comparison that was carried out. Nothing
// here knows what a category or a rule MEANS — the names come from a vocabulary
// the caller supplies.

/** How one comparison ended: match, mismatch, unavailable or notApplicable. */
export type EvidenceState = "match" | "mismatch" | "unavailable" | "notApplicable";

/** How much one rule counts as agreement (`scoreWeight`) and as volume (`evidenceWeight`). */
export interface RuleWeights {
	scoreWeight: number;
	evidenceWeight: number;
}

/** One category: how much it counts, and the weights of its rules. */
export interface CategoryConf {
	weight: number;
	rules: Record<string, RuleWeights>;
}

/** How evidence turns into confidence. */
export interface ConfidenceConf {
	alpha: number;
	beta: number;
	m: number;
	penaltyExponent: number;
	decay: number;
}

/** Everything the engine reads. */
export interface ScoringConfig {
	categories: Record<string, CategoryConf>;
	confidence: ConfidenceConf;
	threshold: number;
}

/**
 * The version of this engine's ARITHMETIC. It changes whenever the numbers the
 * engine returns for the same config and observations change — never for a
 * rename, a comment or a new optional field. Consumers cache the engine's
 * answers under it, so bumping it is what makes an old cache rebuild.
 */
export const SCORING_VERSION = 3;

/** One comparison that was put to the engine. */
export interface Observation {
	category: string;
	rule: string;
	state: EvidenceState;
	x?: number;
	at?: number;
	correlationKey?: string;
	/** Where the element was written in the left record, per §5.0 ("Место наблюдения"). */
	readonly a?: Place;
	/** Where the element was written in the right record, per §5.0 ("Место наблюдения"). */
	readonly b?: Place;
}

/**
 * Where one element of one record lives: its line and optional column, both
 * 0-based, like TypeScript's own positions (§2.5: origin → node → line).
 * Per the spec (§5.0, 3-row table):
 *   `match`             — both sides
 *   `mismatch`          — the side the element is on (only one)
 *   `unavailable` / `notApplicable` — none (no element in the source)
 */
export interface Place {
	readonly line: number;
	readonly column?: number;
	readonly lineEnd?: number;
	readonly columnEnd?: number;
}

/** The legal names: which categories exist, and which rules each one holds. */
export interface Vocabulary {
	categories: readonly string[];
	rules: Record<string, readonly string[]>;
}

/** One scored observation inside a category. */
export interface ScoredItem {
	readonly rule: string;
	readonly state: EvidenceState;
	readonly x: number;
	readonly scoreWeight: number;
	readonly contribution: number;
}

/** One category reduced to a number between 0 and 1. */
export interface CategoryScore {
	readonly id: string;
	readonly weight: number;
	readonly score: number;
	readonly scoreWeightTotal: number;
	readonly mass: number;
	readonly n: number;
	readonly k: number;
	readonly confidence: number;
	readonly volume: number;
	readonly items: readonly ScoredItem[];
}

/** The weighted sum over every category of the config. */
export interface SimilarityResult {
	readonly score: number;
	readonly categories: readonly CategoryScore[];
}

/** One valid observation as the volume arithmetic sees it. */
export interface MassItem {
	readonly category: string;
	readonly rule: string;
	readonly state: EvidenceState;
	readonly evidenceWeight: number;
	readonly index: number;
	readonly factor: number;
	readonly contribution: number;
}

/** The decayed volume of the valid observations. */
export interface MassResult {
	readonly value: number;
	readonly items: readonly MassItem[];
}

/** Evidence turned into a confidence in [0, 1]. */
export interface ConfidenceResult {
	readonly value: number;
	readonly validity: number;
	readonly volume: number;
	readonly n: number;
	readonly k: number;
}

/** The whole answer: how alike, how much evidence, how sure, and the verdict. */
export interface Decision {
	readonly similarity: number;
	readonly categories: readonly CategoryScore[];
	readonly mass: number;
	readonly n: number;
	readonly k: number;
	readonly validity: number;
	readonly volume: number;
	readonly confidence: number;
	readonly score: number;
	readonly threshold: number;
	readonly match: boolean;
}
