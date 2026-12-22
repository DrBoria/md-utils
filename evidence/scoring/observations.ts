// ── WHAT AN OBSERVATION MAY SAY ─────────────────────────────────────────────
//
// One place decides which states carry a number (`match`, `mismatch`), which
// state counts as an attempt (`unavailable`, while `notApplicable` is ignored),
// and where a rule's weights live. Every other module of the engine reads an
// observation through these answers, so the three of them cannot drift apart.

import type { EvidenceState, Observation, Place, RuleWeights, ScoringConfig } from "./types";

/** Every state the engine knows: match, mismatch, unavailable and notApplicable. */
const STATES: readonly string[] = ["match", "mismatch", "unavailable", "notApplicable"];

/** The states that are scored: they carry `x` and take part in the category score. */
const isScored = (state: string): boolean => state === "match" || state === "mismatch";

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

/** The place of one origin span: the start (line, column) and, when the origin carries
 * them, the end of the written text (exclusive, like TypeScript's positions). The
 * report paints the span as it was stored — it never looks for the word in the line.
 * A `null`/absent origin means the source writes no such element — no place. */
const placeOf = (
	origin:
		| {
				readonly line: number;
				readonly column?: number;
				readonly lineEnd?: number;
				readonly columnEnd?: number;
		  }
		| null
		| undefined,
): Place | undefined =>
	origin === null || origin === undefined
		? undefined
		: {
				line: origin.line,
				...(origin.column === undefined ? {} : { column: origin.column }),
				...(origin.lineEnd === undefined ? {} : { lineEnd: origin.lineEnd }),
				...(origin.columnEnd === undefined ? {} : { columnEnd: origin.columnEnd }),
			};

/** Build one observation the way matchers emit it: the state decides whether an
 * `x` is meaningful — scored states (`match`/`mismatch`) carry the number,
 * `unavailable`/`notApplicable` do not; `correlationKey` only appears when the
 * matcher supplies one; the place (`a`/`b`, §5.0) appears only when it is given
 * — `match` carries both sides, `mismatch` the one side the element is on,
 * `unavailable`/`notApplicable` none. */
const observed = (
	category: string,
	rule: string,
	state: EvidenceState,
	x = 1,
	correlationKey?: string,
	places?: { readonly a?: Place; readonly b?: Place },
): Observation => ({
	category,
	rule,
	state,
	...(isScored(state) ? { x } : {}),
	...(correlationKey === undefined ? {} : { correlationKey }),
	...(places?.a === undefined ? {} : { a: places.a }),
	...(places?.b === undefined ? {} : { b: places.b }),
});

export { isScored, isScoredObservation, observed, placeOf, ruleWeightsOf, validateObservations };
