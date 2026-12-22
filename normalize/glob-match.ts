// packages/utils/normalize/glob-match.ts (stateless, 0 dependencies on ESLint/DB)
//
// The path-glob matcher of the architecture document (the `knownDuplicates` entry
// of every product config, §3.1's L3 row): a glob names path segments against
// the segments of a path. `*` matches any run of characters inside one segment,
// `?` matches one character, `**` matches zero or more whole segments. The
// comparison is over the FULL relative path of the file or over its basename —
// a glob with no `/` matches the basename, a glob with `/` matches the path.
//
// The matcher is a pure function of two strings; it holds no repository state and
// carries no product name: the config that holds the glob list belongs to the
// products, the comparison belongs to `@md-code/utils`.

/**
 * One path segment against one glob segment: `*` any run, `?` one character.
 * The comparison is a classic dynamic program — the pattern is the row, the
 * value the column.
 */
const matchSegment = (pattern: string, value: string): boolean => {
	const width = value.length;
	const dp: boolean[][] = Array.from({ length: pattern.length + 1 }, () => new Array<boolean>(width + 1).fill(false));
	dp[0][0] = true;
	for (let i = 0; i <= pattern.length; i += 1) {
		for (let j = 0; j <= width; j += 1) {
			if (!dp[i][j] || i === pattern.length) continue;
			const character = pattern[i];
			if (character === "*") {
				// `*` eats any run of characters in this segment: once a state is
				// reached, every later position of the same row is reachable too
				// (the run may be long). Filling only the single cell `j` would let
				// `*` match the empty run and nothing else.
				for (let k = j; k <= width; k += 1) dp[i + 1][k] = true;
				continue;
			}
			if (character === "?" && j < width) dp[i + 1][j + 1] = true;
			if (character !== "*" && character !== "?" && j < width && character === value[j]) dp[i + 1][j + 1] = true;
		}
	}

	return dp[pattern.length][width];
};

/**
 * A glob's segments against a path's segments: `**` spans zero or more of them,
 * every other glob segment matches exactly one path segment.
 */
const matchSegments = (pattern: readonly string[], value: readonly string[]): boolean => {
	const dp: boolean[][] = Array.from({ length: pattern.length + 1 }, () => new Array<boolean>(value.length + 1).fill(false));
	dp[0][0] = true;
	for (let i = 0; i <= pattern.length; i += 1) {
		for (let j = 0; j <= value.length; j += 1) {
			if (!dp[i][j] || i === pattern.length) continue;
			if (pattern[i] === "**") {
				// `**` eats the current segment and/or the pattern segment itself.
				dp[i + 1][j] = true;
				if (j < value.length) dp[i][j + 1] = true;
			} else if (j < value.length && matchSegment(pattern[i], value[j])) {
				dp[i + 1][j + 1] = true;
			}
		}
	}

	return dp[pattern.length][value.length];
};

/**
 * Does one glob match one path?
 *
 * A glob with no `/` matches the basename of the path; a glob with `/` matches
 * the segments of the path. The separator is always `/` — a Windows `\` in the
 * path is read as `/` before the comparison.
 */
export function pathGlobMatches(pattern: string, path: string): boolean {
	const normalized = path.split("\\").join("/");
	const segments = normalized.split("/");
	const base = segments[segments.length - 1];
	const glob = pattern.split("/");

	return matchSegments(glob, segments) || matchSegments(glob, [base]);
}
