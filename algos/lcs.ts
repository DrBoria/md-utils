// ── LONGEST COMMON SUBSEQUENCE OF TWO SEQUENCES ────────────────────────────
//
// One comparison of two ordered lists — the control-flow chains of one product
// are one consumer of it; the algorithm knows no domain. The classic DP table
// of two sequences, returned as the LENGTH of the longest common subsequence.

/**
 * The length of the longest common subsequence of `left` and `right`, in the
 * order each sequence already has. Equal sequences give the length of either.
 */
export const lcsLength = <T>(left: readonly T[], right: readonly T[]): number => {
	const rows = left.length + 1;
	const cols = right.length + 1;
	// One row is enough: the DP reads only the row above it.
	let previous = new Array<number>(cols).fill(0);
	let current = new Array<number>(cols).fill(0);
	for (let i = 1; i < rows; i += 1) {
		const a = left[i - 1];
		for (let j = 1; j < cols; j += 1) {
			current[j] = a === right[j - 1] ? previous[j - 1] + 1 : Math.max(previous[j], current[j - 1]);
		}
		[previous, current] = [current, previous];
	}

	return previous[cols - 1] ?? 0;
};

/**
 * The agreement share of two sequences as LCS: the length of the longest common
 * subsequence over the size of the longer sequence. 1 when both are empty
 * (nothing to disagree about).
 */
export const lcsSimilarity = <T>(left: readonly T[], right: readonly T[]): number => {
	const longer = Math.max(left.length, right.length);
	if (longer === 0) return 1;

	return lcsLength(left, right) / longer;
};