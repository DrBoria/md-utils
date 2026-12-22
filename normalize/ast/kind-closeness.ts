// packages/utils/normalize/ast/kind-closeness.ts — per-pair closeness of
// normal-form kinds: a table, not a formula.

/**
 * Closeness of two normal-form kind keys, one value per unordered pair.
 * A pair with no entry is not close.
 */
import { lookupOf } from "../../collection/lookup";

const KIND_CLOSENESS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
	"BRANCH{if}": { "BRANCH{switch}": 0.8 },
	"LOOP{while}": { "LOOP{for}": 0.5 },
};

/** The closeness of two normal-form kind keys, or null when the table has no entry. */
const kindCloseness = (left: string, right: string): number | null =>
	lookupOf(KIND_CLOSENESS, left)?.[right] ?? lookupOf(KIND_CLOSENESS, right)?.[left] ?? null;

export { kindCloseness };
