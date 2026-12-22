// The contracts of `@md-code/utils/fs`: what a directory walk and a root search
// are configured with. The shapes are here; the walk itself and the root search
// sit next to them, because reading a directory is host work.
/**
 * The scope of a walk, taken as an argument: which extensions to keep and which
 * folders to skip are the caller's policy, never a built-in one.
 */
type WalkOptions = {
	// Extensions to keep, matched as a suffix of the file name; every file
	// when omitted.
	exts?: readonly string[];
	// Folder names the walk never descends into; none when omitted.
	ignoreDirs?: readonly string[];
	// Return true to skip one directory (absolute path): the caller's own
	// policy, e.g. a folder its project config ignores.
	skipDir?: (dir: string) => boolean;
	// Visit dot-entries too. A dot directory usually holds tooling, not source,
	// so the default skips them; a caller whose scan scope lists such folders by
	// name opts back in.
	dot?: boolean;
	// Called for a folder the walk could not read, instead of dropping it in
	// silence: a short file list must never look like a complete one.
	onUnreadable?: (dir: string, error: unknown) => void;
};

/**
 * Markers a root search looks for. `markers` is always an argument, never a
 * built-in list.
 */
type FindRepoRootOptions = {
	// Some callers only accept a directory as the repo root when it ALSO holds a
	// package.json (a bare marker next to the tool's own dir is not enough).
	// Default false: the marker alone decides.
	requirePackageJson?: boolean;
};

export type { FindRepoRootOptions, WalkOptions };
