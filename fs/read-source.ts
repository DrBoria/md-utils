// NODE-ONLY. Read one file together with the stat an index records for it.
import fs from "node:fs";

// The text of one file plus the stat the index records for it. Two syscalls, not
// one: `statSync` is what tells the index whether the bytes it now holds are
// current, and reading the text cannot answer that. A file that disappeared
// between the two calls is reported as absent instead of throwing — the caller's
// answer to "source vanished mid-build" is to skip it, not to abort.
const readSource = (abs: string): { text: string; size: number; mtimeMs: number } | null => {
	try {
		const text = fs.readFileSync(abs, "utf8");
		const stat = fs.statSync(abs);

		return { text, size: stat.size, mtimeMs: stat.mtimeMs };
	} catch {
		return null;
	}
};

export { readSource };
