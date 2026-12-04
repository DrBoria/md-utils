// WHICH PROCESS IS THIS. A rule that has to wait for an index cannot wait at all,
// and the same code runs under two very different parents: a tool run in a
// terminal, where the process may block on a worker and the answer is "ready"
// when the call returns, and an editor's language server, where blocking the
// thread blocks every other file the server is handling. The two cases differ by
// one fact — who started the process — and that fact is one string in the
// argument vector.
//
// THE DECISIONS ARE PURE, THE READING IS NOT. `isCliEntry` and `isFlagOn` answer
// about values they are handed; `./runtime` reads `process.argv` and `process.env`
// and calls them. That split is what makes the two answers testable without a
// process.
import { FLAG_ON } from "./constants";

/** The last path segment of `file`, with either separator. */
const baseNameOf = (file: string): string => {
	const index = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));

	return index === -1 ? file : file.slice(index + 1);
};

/**
 * True when `entry` names the same script as `script` — "this process was started
 * as the given script". Compared on the last path segment, so an absolute entry
 * (`/usr/bin/node` … `/bin/x.js`) matches the bare script name (`x.js`).
 */
const isCliEntry = (entry: string | undefined, script: string): boolean =>
	typeof entry === "string" && baseNameOf(entry) === baseNameOf(script);

/** An environment flag as a boolean: only the exact value `"1"` is on. */
const isFlagOn = (value: string | undefined): boolean => value === FLAG_ON;

export { isCliEntry, isFlagOn };
