// packages/utils/normalize/markup/tag-closeness.ts — per-pair closeness of
// markup tags: lower-case native tags, a table, not a formula.

/**
 * Closeness of two native tags, one value per unordered pair.
 * A pair with no entry is not close.
 */
import { lookupOf } from "../../collection/lookup";

const TAG_CLOSENESS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
	div: { article: 0.7, header: 0.7, footer: 0.7, figure: 0.6, p: 0.3, h2: 0.2 },
};

/** The closeness of two tags (compared in lower case), or null when the table has no entry. */
const tagCloseness = (left: string, right: string): number | null => {
	const a = left.toLowerCase();
	const b = right.toLowerCase();

	return lookupOf(TAG_CLOSENESS, a)?.[b] ?? lookupOf(TAG_CLOSENESS, b)?.[a] ?? null;
};

export { tagCloseness };
