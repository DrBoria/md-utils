// ── FUZZY ───────────────────────────────────────────────────────────────────
//
// "Are these two names the same name, spelled with a typo?" Two halves answer it:
// the EDIT distance (a typo is a small edit) and the WORDS (`date_range` and
// `dateRange` are the same two words) — neither alone is enough. `fuzzyMatchSets`
// is the pairing half: which name of one set answers which of the other.

import { splitWords } from "./splitWords";

/** How the two halves of `nameSimilarity` are mixed (both halves default to 0.5). */
export interface NameWeights {
	readonly levenshtein?: number;
	readonly token?: number;
}

/** One pair of names from `fuzzyMatchSets`, and how much they count as the same. */
export interface FuzzyPair {
	readonly left: string;
	readonly right: string;
	readonly similarity: number;
	readonly exact: boolean;
}

/** The knobs `fuzzyMatchSets` reads: the lowest spelling similarity a near miss may have. */
export interface FuzzyOptions {
	readonly floor?: number;
}

const SPELLING_WEIGHT = 0.5;
const WORD_WEIGHT = 0.5;
const NEAR_MISS_FLOOR = 0.8;
/** Edits between two spellings: insertions, deletions, substitutions. */
const levenshtein = (a: string, b: string): number => {
	if (a === b) return 0;
	if (a.length === 0) return b.length;
	if (b.length === 0) return a.length;
	let previous = Array.from({ length: b.length + 1 }, (_, at) => at);
	for (let row = 1; row <= a.length; row += 1) {
		const current = [row];
		for (let column = 1; column <= b.length; column += 1) {
			const edit = a[row - 1] === b[column - 1] ? 0 : 1;
			current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + edit);
		}
		previous = current;
	}

	return previous[b.length];
};

/** The share of the longer spelling that is NOT an edit: `1 − lev / max(len)`. */
const normalizedLevenshtein = (a: string, b: string): number => {
	const longest = Math.max(a.length, b.length);
	return longest === 0 ? 1 : 1 - levenshtein(a, b) / longest;
};

/** Words of a written name, lowercased: `dateRange` and `date_range` agree. */
const wordsOf = (name: string): Set<string> => new Set(splitWords(name).map((word) => word.toLowerCase()));

/** Jaccard of the two names' word sets; two word-less names agree (1). */
const tokenOverlap = (a: string, b: string): number => {
	const left = wordsOf(a);
	const right = wordsOf(b);
	if (left.size === 0 && right.size === 0) return 1;
	if (left.size === 0 || right.size === 0) return 0;
	const shared = Array.from(left).filter((word) => right.has(word)).length;
	return shared / (left.size + right.size - shared);
};

/** The mixed spelling/word score; the spelling half runs on lowercased names. */
const nameSimilarity = (a: string, b: string, weights: NameWeights = {}): number => {
	const spelling = weights.levenshtein ?? SPELLING_WEIGHT;
	const words = weights.token ?? WORD_WEIGHT;
	const total = spelling + words;
	if (total === 0) return 0;
	return (spelling * normalizedLevenshtein(a.toLowerCase(), b.toLowerCase()) + words * tokenOverlap(a, b)) / total;
};

/**
 * Pair two name sets one-to-one: identical spellings first, then greedy near
 * misses at or above `floor`, most similar first, one partner per name. An
 * unmatched name is absent from the result, not a non-match.
 */
const fuzzyMatchSets = (left: readonly string[], right: readonly string[], options: FuzzyOptions = {}): FuzzyPair[] => {
	const floor = options.floor ?? NEAR_MISS_FLOOR;
	const pairs: FuzzyPair[] = [];
	const freeRight = [...right];
	const restLeft: string[] = [];
	for (const name of left) {
		const at = freeRight.indexOf(name);
		if (at >= 0) {
			pairs.push({ left: name, right: freeRight[at], similarity: 1, exact: true });
			freeRight.splice(at, 1);
		} else restLeft.push(name);
	}
	const nearMisses: FuzzyPair[] = [];
	for (const name of restLeft)
		for (const other of freeRight) {
			const similarity = normalizedLevenshtein(name.toLowerCase(), other.toLowerCase());
			if (similarity >= floor) nearMisses.push({ left: name, right: other, similarity, exact: false });
		}
	nearMisses.sort((a, b) => b.similarity - a.similarity || a.left.localeCompare(b.left) || a.right.localeCompare(b.right));
	const usedLeft = new Set<string>();
	const usedRight = new Set<string>();
	for (const pair of nearMisses) {
		if (usedLeft.has(pair.left) || usedRight.has(pair.right)) continue;
		usedLeft.add(pair.left);
		usedRight.add(pair.right);
		pairs.push(pair);
	}

	return pairs;
};

/** The name of `names` that resembles `name` most, or `null` when none is close. */
const bestMatch = (name: string, names: readonly string[], floor = NEAR_MISS_FLOOR): string | null => {
	const pairs = fuzzyMatchSets([name], names, { floor });
	return pairs.length > 0 ? pairs[0].right : null;
};
export { bestMatch, fuzzyMatchSets, levenshtein, nameSimilarity, normalizedLevenshtein, tokenOverlap };
