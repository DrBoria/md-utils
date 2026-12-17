// NODE-ONLY. THE ONE ABSOLUTE SPELLING OF A PATH.
//
// `relativePathOf` gives a file its root-relative POSIX form — the string an
// index stores. A caller that has no root yet (the ESLint file list, a config
// folder) still needs ONE absolute form of the same path, so that stat, ESLint
// and every comparison agree on it instead of each writing its own. This is
// that form: the absolute path, `/`-separated, whatever platform separator the
// path arrived with. It is a spelling, never a comparison.
import path from "node:path";

/** `file` as an absolute, `/`-separated path — the absolute twin of `relativePathOf`. */
const absolutePosix = (file: string): string => path.resolve(file).split(path.sep).join("/");

export { absolutePosix };
