// NODE-ONLY. THE ONE RELATIVE FORM AN INDEX STORES.
//
// A file may sit inside the lint root (`src/a.ts`) or above it (`../ext/b.ts`).
// Both are stored as a path relative to the lint root, with `/` separators, so a
// file has one spelling whatever side of the root it sits on.
import path from "node:path";

/** `file` relative to `root`, POSIX separators, `..` segments kept. */
const relativePathOf = (root: string, file: string): string =>
	path.relative(path.resolve(root), path.resolve(file)).split(path.sep).join("/");

export { relativePathOf };
