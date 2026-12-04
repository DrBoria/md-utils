// NODE-ONLY. A file as a fingerprint spells it: relative to the root it was
// listed under and with `/` between the folders. The SAME directory reaches a
// tool under two spellings on Windows — `C:\\…` from a shell, `c:\\…` from an
// editor — and a hash taken over the absolute string would call the index built
// by one of them foreign to the other. Relative to the root the spelling of the
// root is gone; on Windows, where the file system itself ignores case, the rest
// is folded too. Which platform's rules apply is the caller's argument.
import * as path from "node:path";

const snapshotKey = (root: string, file: string, platform: string): string => {
	const fold = (text: string): string => (platform === "win32" ? text.toLowerCase() : text);
	const rel = path.relative(fold(root), fold(file));
	const key = rel === "" || rel.startsWith("..") ? path.basename(file) : rel;

	return fold(key.split(path.sep).join("/"));
};

export { snapshotKey };
