// NODE-ONLY. The root-relative, POSIX-separated form an index stores.
import path from "node:path";

// `abs` relative to `root`, always with `/`. The manifest stores these strings,
// so a scope built on Windows must not depend on the platform's separator.
const relPosix = (root: string, abs: string): string => path.relative(root, abs).split(path.sep).join("/");

export { relPosix };
