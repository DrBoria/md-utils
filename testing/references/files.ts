// ── THE COPY, AND WHAT THE RUN LEFT IN IT ───────────────────────────────────
//
// Bulk work is the host's: the sheet is copied with `cp` (a symlink stays a
// link), the folder is removed with `rm`, and the listing and the path spelling
// come from the package's own `walk` / `relPosix`, so this folder holds no
// second opinion about what a file list is.
//
// A NESTED SHEET IS ITS OWN CASE: a sub-folder that holds an `expected.json` is
// copied into no run — it is a case of its own, with its own sheet.

import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { relPosix, walk } from "@md-code/utils/fs";

/**
 * Every file under `rootDir`, POSIX-relative and sorted. An empty suffix keeps
 * every name — dot-files and files without an extension included — and the walk
 * never descends into a linked folder.
 */
const listFiles = (rootDir: string): readonly string[] =>
	walk(rootDir, { exts: [""], ignoreDirs: [], dot: true })
		.map((file) => relPosix(rootDir, file))
		.sort((left, right) => left.localeCompare(right));

/** Copy the sheet — and not its nested sheets — into `runDir`, then list what the copy holds. */
const copySheet = async (sheetDir: string, runDir: string): Promise<readonly string[]> => {
	await mkdir(runDir, { recursive: true });
	for (const entry of await readdir(sheetDir, { withFileTypes: true })) {
		const from = join(sheetDir, entry.name);
		if (entry.isDirectory() && existsSync(join(from, "expected.json"))) continue;
		await cp(from, join(runDir, entry.name), { recursive: true, dereference: false, force: true });
	}

	return listFiles(runDir);
};

/** Remove one folder with everything in it; false when the removal failed. */
const removeTree = (dir: string): Promise<boolean> =>
	rm(dir, { recursive: true, force: true }).then(
		() => true,
		() => false,
	);

export { copySheet, listFiles, removeTree };
