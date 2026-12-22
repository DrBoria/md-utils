"use strict";

// packages/utils/report/phrases — the one home of the report's sentences. The
// wording is chosen HERE, once: a product states the VALUES (labels, scores,
// weights, counts) and this module fills a template. The text is built the same
// way whether it is printed by the terminal or carried by a page document, so
// the two cannot drift apart.
//
// Both surfaces are declared here: `PHRASES` holds the wording and `fill` the
// filling, and both are exported as this subpath's public API.

/** The wording of every sentence the products print, as `{placeholder}` templates. */
const PHRASES = {
	// ── The sentence of a verdict ───────────────────────────────────────────
	// One sentence, no detail tail: the detail is the terminal's own printer's
	// work, built from the numbers when the CLI prints.
	sentenceDuplicate: "{left} duplicates {right} — score {score}. Use the canonical component instead.",
	sentenceSame: "{left} repeats {right} — score {score} that these are the same shape.",
	sentenceBlock:
		"{left} repeats a block of {right} — score {score} ({categories}). Reuse the canonical component.",
	sentencePart: "{left} copies a part of canonical {right} — score {score}. Reuse the canonical component.",
	sentenceGroup: "Group of duplicates:{connections}",

	// ── Why a category agreed ───────────────────────────────────────────────
	headline: "score {confidence} — {top} contributes {share} of it.",
	signal: "{label} agrees at {score} · weight {weight} — it compares {what}.",
	signalDisagrees: "{label} agrees only at {score} · weight {weight} — it compares {what}.",
	signalOff: "{label} has no evidence for this pair, its weight was redistributed.",

	// ── The terminals of the CLI detail lines ────────────────────────────────
	// The detail is one line per category and one line per link; these are the
	// connectors that put the numbers into them.
	detailPlaces: "places  {left}:{leftLine} ↔ {right}:{rightLine}",
	detailCategory: "{label}  score {score}",
	detailCounts: "n/k {n}/{k}",
	detailWeight: "weight {weight}",
	detailContribution: "contribution {contribution}",
	detailWhy: "— {why}",
	detailItems: "· items {items}",
	detailLinks: "links {count}",
	detailLink: "{label}  {left} ↔ {right}",
	detailEndMissing: "—",
	detailEnd: "{name} {path}:{line}:{column}",
	detailEndBare: "{path}:{line}:{column}",
} as const;

/** The placeholders a template may carry. */
type Placeholder =
	| "left"
	| "right"
	| "leftLine"
	| "rightLine"
	| "score"
	| "categories"
	| "connections"
	| "top"
	| "share"
	| "confidence"
	| "label"
	| "weight"
	| "what"
	| "n"
	| "k"
	| "contribution"
	| "why"
	| "items"
	| "count"
	| "path"
	| "line"
	| "column"
	| "name";

/** The values a template is filled with; every value is already text. */
type PhraseValues = Readonly<Partial<Record<Placeholder, string | number>>>;

/**
 * Fill a `{placeholder}` template with the given values. A placeholder with no
 * value stays in the text as `{name}`, so a typo in a key is visible rather
 * than silent.
 */
const fill = (template: string, values: PhraseValues): string =>
	template.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (match, key: string) => {
		const value = values[key as Placeholder];

		return value === undefined ? match : String(value);
	});

export { PHRASES, fill };
export type { PhraseValues };
