// THE DIFFERENCE OF TWO SETS: what both hold, what only the left holds and what
// only the right holds. The members are strings the caller has already named
// however it likes (a row's `path:line:code`, a group's members); this module
// knows no vocabulary of its own and no meaning behind a difference — it only
// says where two sets of strings disagree.

/** The three parts of a set difference: the shared members and the two one-sided ones. */
export interface SetDifference {
	/** Members both the left and the right set hold. */
	shared: string[];
	/** Members only the left set holds. */
	onlyLeft: string[];
	/** Members only the right set holds. */
	onlyRight: string[];
}

/**
 * Compare two sets of strings as multisets. Both sides lose repeats: the same
 * member named twice is one member, because a comparison is about which members
 * exist, not how many times a caller repeated one.
 */
export const diffSets = (left: readonly string[], right: readonly string[]): SetDifference => {
	const leftMembers = new Set(left);
	const rightMembers = new Set(right);

	return {
		shared: Array.from(leftMembers).filter((member) => rightMembers.has(member)).sort(),
		onlyLeft: Array.from(leftMembers).filter((member) => !rightMembers.has(member)).sort(),
		onlyRight: Array.from(rightMembers).filter((member) => !leftMembers.has(member)).sort(),
	};
};
