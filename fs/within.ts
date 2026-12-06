// ── IS A PATH INSIDE ONE OF THESE ROOTS? ────────────────────────────────────
//
// A caller that owns a lint root and also names folders outside it asks one
// question of every path it meets: is this file mine? The answer is a pure
// string question — no filesystem, no glob, no vocabulary of any tool.
//
// Both sides are compared with the platform's separator stripped of a trailing
// one, so `src/ui` and `src/ui/` name the same root, and a sibling `src/uikit`
// is never mistaken for a child of `src/ui`.

/** `value` without a trailing separator (the filesystem root keeps its own). */
const trimmed = (value: string): string => {
	const trimmedValue = value.replace(/[\\/]+$/, "");

	return trimmedValue === "" ? value : trimmedValue;
};

/**
 * Whether `path` is one of `roots` or sits below one. A root is matched at a
 * separator boundary, so a prefix that is only a name prefix does not count.
 */
export const isWithin = (path: string, roots: readonly string[]): boolean =>
	roots.some((root) => {
		const base = trimmed(root);
		if (path === base) return true;
		if (!path.startsWith(base)) return false;

		return path.length > base.length && (path[base.length] === "/" || path[base.length] === "\\");
	});
