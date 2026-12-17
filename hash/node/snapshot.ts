// NODE-ONLY. What a directory tree CONTAINS right now: the names and the bytes,
// not the mtime. A rebuild that reproduces the same output changes nothing here,
// so it does not invalidate the stored index — the reason this is a content
// hash at all, and not a stat.
//
// THE WALK IS AN ARGUMENT. Which folders to skip and which extensions to keep
// are the caller's policy; the walker that applies them is the caller's too
// (the filesystem category's `walk` fits this contract as it is). This module
// owns the hashing: keys relative to the first root, file bytes in fixed chunks,
// one line per file.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { digest } from "./digest";
import { snapshotKey } from "./snapshot-key";

// The scope a walker is called with.
type WalkerOptions = {
	// Extensions to keep, by the walker's own matching rule.
	exts: readonly string[];
	// Folder names the walk never descends into.
	ignoreDirs: readonly string[];
};

// A directory walk this hashing can be built on: absolute paths of the files
// under `dir` within the given scope, in any order (the snapshot sorts them).
type Walker = (dir: string, options: WalkerOptions) => string[];

// A walker keeps a file whose name ends with one of the suffixes it is given, so
// an empty suffix keeps every file — the scope `hashSnapshot` asks for when the
// caller named no extensions.
const ALL_FILES: readonly string[] = [""];

// A fingerprint of a walk: the directories, the scope of the walk, the walker
// itself, the spelling of the keys and the width of the hash are all arguments.
type SnapshotOptions = {
	// The directories to walk. The first one is the root the keys are taken
	// relative to.
	dirs: readonly string[];
	// Folder names the walk never descends into.
	skipDirs: readonly string[];
	// Extensions to keep from the walked files; all of them when omitted.
	exts?: readonly string[];
	// The walker that lists the files, so no walk lives in this category.
	walk: Walker;
	// The platform whose path rules spell the keys (`snapshotKey`).
	platform: string;
	// Hex characters kept of the hash.
	chars: number;
};

const HASH_CHUNK = 64 * 1024;

// sha256 of one file's BYTES, read in fixed chunks: no file is ever held whole in
// memory, and a file that disappears between the walk and the read hashes as "?"
// instead of throwing a working run off the cold path.
const hashFileContent = (file: string, buffer: Buffer): string => {
	let fd: number;
	try {
		fd = fs.openSync(file, "r");
	} catch {
		return "?";
	}
	const hash = crypto.createHash("sha256");
	try {
		for (;;) {
			const read = fs.readSync(fd, buffer, 0, buffer.length, null);
			if (read <= 0) break;
			hash.update(buffer.subarray(0, read));
		}
	} catch {
		return "?";
	} finally {
		fs.closeSync(fd);
	}

	return hash.digest("hex");
};

const hashSnapshot = (options: SnapshotOptions): string => {
	const { dirs, exts, platform, chars } = options;
	const root = dirs[0] ?? "";
	const files: string[] = [];
	for (const dir of dirs) files.push(...options.walk(dir, { exts: exts ?? ALL_FILES, ignoreDirs: options.skipDirs }));
	const wanted = exts ? files.filter((file) => exts.includes(path.extname(file))) : files;
	wanted.sort();
	const buffer = Buffer.allocUnsafe(HASH_CHUNK);
	const lines: string[] = [];
	for (const file of wanted) lines.push(`${snapshotKey(root, file, platform)}\u0000${hashFileContent(file, buffer)}\n`);

	return digest(lines.join(""), chars);
};

export { ALL_FILES, hashSnapshot };
export type { SnapshotOptions, Walker, WalkerOptions };
