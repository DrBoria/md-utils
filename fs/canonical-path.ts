// NODE-ONLY. THE ONE SPELLING OF A PATH.
//
// One file can reach the disk under several spellings: a manifest stores it
// relative to the lint root, an import graph stores it absolute, and a symlinked
// home (`/home/x` → `/var/home/x`) gives it a second absolute form. Two strings
// that name the same file must not fail every «is this the same file» test, so
// the index and every rule compare ONE form: the path relative to the lint root,
// `/`-separated, `..` kept for anything outside the root. Standardise first,
// then compute — the string never contains a machine's home or absolute prefix.

import fs from "node:fs";
import path from "node:path";
import { canonicalRoot } from "./canonical-root";

// A path that exists may be spelled through a symlink; a path that does not yet
// exist (editor buffer, deleted file) must still give the string it will give
// once it exists. Probing the nearest existing parent and joining the missing
// segments back keeps that promise instead of half-canonicalising the path.
const realOrNearestParent = (abs: string): string => {
	const missing: string[] = [];
	let current = abs;
	while (true) {
		try {
			const real = fs.realpathSync.native(current);
			return missing.length === 0 ? real : path.join(real, missing.join("/"));
		} catch {
			const parent = path.dirname(current);
			if (parent === current) return abs;
			missing.push(path.basename(current));
			current = parent;
		}
	}
};

/**
 * The one form of a file or any path: relative to `root`, `/` separators, `..`
 * kept for a target outside the root. Never absolute — no fallback to one.
 */
const canonicalPath = (root: string, target: string): string => {
	const realRoot = canonicalRoot(path.resolve(root));
	const abs = path.resolve(realRoot, target);
	return path.relative(realRoot, realOrNearestParent(abs)).split(path.sep).join("/");
};

// A folder carries no trailing separator, so `src/ui` and `src/ui/` are one
// entry in the index — `folder + "/"` then defines «inside» at a segment edge.
const canonicalFolder = (root: string, folder: string): string => canonicalPath(root, folder).replace(/\/+$/, "");

// Order is kept (the caller's order is the meaningful one), duplicates dropped
// so a folder named twice does not enter the index twice.
const canonicalFolders = (root: string, folders: readonly string[]): string[] => {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const folder of folders) {
		const canonical = canonicalFolder(root, folder);
		if (seen.has(canonical)) continue;
		seen.add(canonical);
		result.push(canonical);
	}
	return result;
};

// An alias's location is a folder: same resolution as any other path, so `ui`,
// `./ui`, an absolute spelling and a `..` spelling collapse to one string. The
// name stays the caller's own label.
const canonicalAlias = (root: string, alias: { name: string; location: string }): { name: string; location: string } => {
	return { name: alias.name, location: canonicalFolder(root, alias.location) };
};

// Both sides are already canonical, so equality suffices — written once here so
// no rule ever writes `===` for two paths again.
const samePath = (a: string, b: string): boolean => a === b;

// Matching stops at the separator boundary: `src/utils2` is a sibling of
// `src/utils`, not inside it. A path equal to the folder counts as inside.
const inFolder = (filePath: string, folder: string): boolean => {
	if (filePath === folder) return true;
	return filePath.startsWith(folder + "/");
};

export { canonicalAlias, canonicalFolder, canonicalFolders, canonicalPath, inFolder, samePath };
