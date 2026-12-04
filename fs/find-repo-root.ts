// NODE-ONLY. Walk up from a start directory to the first one carrying a marker
// the caller names — `markers` is an argument, never a built-in list. Pure: the
// start directory is an argument, never the cwd, and nothing is cached or
// written.
import fs from "node:fs";
import path from "node:path";

import type { FindRepoRootOptions } from "./types";

// True when `dir` carries one of the markers (and, if asked, a package.json).
// `requirePackageJson` is checked FIRST so a directory without a package.json is
// skipped without ever being read — the same short-circuit the callers had.
const hasMarker = (dir: string, markerSet: Set<string>, requirePackageJson: boolean): boolean => {
	if (requirePackageJson && !fs.existsSync(path.join(dir, "package.json"))) return false;
	if (!fs.existsSync(dir)) return false;
	try {
		return fs.readdirSync(dir).some((name) => markerSet.has(name));
	} catch {
		// An unreadable directory carries no visible marker: the walk-up reports
		// "not this one" and keeps going, exactly as it does for a missing dir.
		return false;
	}
};

// Walk up from `startDir` to the first directory carrying one of `markers`;
// `null` when the filesystem root is reached without a hit.
const findRepoRoot = (
	startDir: string,
	markers: readonly string[],
	{ requirePackageJson = false }: FindRepoRootOptions = {},
): string | null => {
	const markerSet = new Set(markers);
	let dir = path.resolve(startDir);
	for (;;) {
		if (hasMarker(dir, markerSet, requirePackageJson)) return dir;
		const parent = path.dirname(dir);
		if (parent === dir) return null;
		dir = parent;
	}
};

export { findRepoRoot };
