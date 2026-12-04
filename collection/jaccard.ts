// ── JACCARD ─────────────────────────────────────────────────────────────────
//
// How much two sets have in common: the shared members over all the members
// either one holds. Repeats are not counted — the same member named twice is one
// member, because the question is which members exist, not how many times.
//
// An empty side has nothing to compare, so the answer is 0 rather than `NaN`.

/**
 * The Jaccard index of two sets: `|A∩B| / |A∪B|`, or 0 when either side is empty.
 *
 * `jaccard(["a", "b"], ["b", "c"])` → `1 / 3`.
 */
const jaccard = (a: readonly unknown[], b: readonly unknown[]): number => {
	const left = new Set(a);
	const right = new Set(b);
	if (left.size === 0 || right.size === 0) return 0;
	let shared = 0;
	left.forEach((item) => {
		if (right.has(item)) shared += 1;
	});
	const union = left.size + right.size - shared;

	return union === 0 ? 0 : shared / union;
};

export { jaccard };
