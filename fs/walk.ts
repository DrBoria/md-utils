// NODE-ONLY. A directory walk that takes its whole scope as an argument: which
// extensions to keep and which folders to skip are the caller's policy, never a
// built-in one. Depth-first `readdirSync` order, extension matching by suffix
// (`endsWith`) rather than `path.extname`, so every caller that shares this walk
// sees the same files.
import fs from "node:fs";
import path from "node:path";
import type { Dirent } from "node:fs";

import type { WalkOptions } from "./types";

// Absolute paths of every file under `dir` whose name ends with one of `exts`
// (every file when `exts` is omitted), in depth-first `readdirSync` order.
// Dot-entries and `ignoreDirs` folders are skipped unless `dot` asks for them,
// and `skipDir` can drop a folder by the caller's own policy; a folder that
// cannot be read contributes nothing (no throw) and is reported through
// `onUnreadable` when given.
const walk = (dir: string, { exts = [""], ignoreDirs = [], skipDir, dot = false, onUnreadable }: WalkOptions = {}): string[] => {
	const ignoreSet = new Set(ignoreDirs);
	const out: string[] = [];
	const visit = (d: string): void => {
		let list: Dirent[];
		try {
			list = fs.readdirSync(d, { withFileTypes: true });
		} catch (error) {
			onUnreadable?.(d, error);

			return;
		}
		for (const entry of list) {
			if ((!dot && entry.name.startsWith(".")) || ignoreSet.has(entry.name)) continue;
			const full = path.join(d, entry.name);
			if (entry.isDirectory()) {
				if (skipDir?.(full) === true) continue;
				visit(full);
			} else if (exts.some((e) => entry.name.endsWith(e))) {
				out.push(full);
			}
		}
	};
	visit(dir);

	return out;
};

export { walk };
