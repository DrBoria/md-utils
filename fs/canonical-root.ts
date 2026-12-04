// NODE-ONLY. One spelling per project root, so every path comparison agrees.
import fs from "node:fs";

// The real path of a project root, in the form every other path is compared
// against. `realpathSync.native` resolves symlinked workspaces (`/home/x` → the
// checkout it points at) so two spellings of one root do not produce two index
// files. On Windows the filesystem is case-insensitive but the strings are not,
// so the root is lowercased there — the only place the difference matters —
// while a path that cannot be resolved (deleted between calls) is returned as
// given, because a root that no longer exists is still the caller's root.
const canonicalRoot = (dir: string): string => {
	let real: string;
	try {
		real = fs.realpathSync.native(dir);
	} catch {
		real = dir;
	}

	return process.platform === "win32" ? real.toLowerCase() : real;
};

export { canonicalRoot };
