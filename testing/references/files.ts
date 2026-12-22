// ── THE COPY, AND WHAT THE RUN LEFT IN IT ───────────────────────────────────
//
// Bulk work is the host's: the sheet is copied with `cp` (a symlink stays a
// link), the folder is removed with `rm`, and the listing and the path spelling
// come from the package's own `walk` / `relPosix`, so this folder holds no
// second opinion about what a file list is.
//
// A NESTED SHEET IS ITS OWN CASE: a sub-folder that holds an `expected.json` is
// copied into no run — it is a case of its own, with its own sheet.

import { existsSync, readFileSync } from "node:fs";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";

import { relPosix, walk } from "@md-code/utils/fs";

/**
 * Every file under `rootDir`, POSIX-relative and sorted. The walk keeps every
 * name — dot-files and files without an extension included — and never descends
 * into a linked folder.
 */
const listFiles = (rootDir: string): readonly string[] =>
	walk(rootDir, { dot: true })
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

/** The ESLint ignores a sheet declares in its own config files. */
export interface SheetIgnores {
	readonly ignores: readonly string[];
}

/** Extract the string literals of every `ignores: [ ... ]` array in one config text. */
const ignoresOfText = (text: string, out: Set<string>): void => {
	const block = /ignores\s*:\s*\[([^\]]*)\]/g;
	for (let match = block.exec(text); match !== null; match = block.exec(text)) {
		const body = match[1] ?? "";
		const literal = /["'`]([^"'`]+)["'`]/g;
		for (let item = literal.exec(body); item !== null; item = literal.exec(body)) {
			const pattern = item[1];
			if (pattern !== undefined && pattern !== "") out.add(pattern);
		}
	}
};

/**
 * The ignores a sheet's own `eslint.config.cjs` files declare. The reference runner
 * generates its own flat config at the sheet root, so the sheet's declared ignores
 * (machine folders under `dist/`, `node_modules/`) are merged into that flat config
 * as its global `ignores` — ESLint's own property, honoured by ESLint itself.
 */
const sheetIgnoresOf = (runDir: string): SheetIgnores => {
	const patterns = new Set<string>();
	for (const file of walk(runDir, { dot: true })) {
		if (basename(file) !== "eslint.config.cjs") continue;
		ignoresOfText(readFileSync(file, "utf8"), patterns);
	}

	return { ignores: Array.from(patterns).sort((left, right) => left.localeCompare(right)) };
};

/** Remove one folder with everything in it; false when the removal failed. */
const removeTree = (dir: string): Promise<boolean> =>
	rm(dir, { recursive: true, force: true }).then(
		() => true,
		() => false,
	);

export { copySheet, listFiles, removeTree, sheetIgnoresOf };
