// The single entry of `@md-code/utils/fs`: the filesystem primitives, one meaning
// per module. Every scope (extensions, ignored folders, root markers) is an
// argument — nothing here decides a policy for the caller.
export { absolutePosix } from "./absolute-posix";
export { canonicalRoot } from "./canonical-root";
export { canonicalAlias, canonicalFolder, canonicalFolders, canonicalPath, inFolder, samePath } from "./canonical-path";
export { ensureDir } from "./ensure-dir";
export { findRepoRoot } from "./find-repo-root";
export { readSource } from "./read-source";
export { relativePathOf } from "./relative-path";
export { relPosix } from "./rel-posix";
export { walk } from "./walk";
export { writeFileAtomic } from "./write-file-atomic";
export { isWithin } from "./within";
export { matchAliasPrefix, stripTrailingSlash, toPosixPath } from "./posix-helpers";
export type { FindRepoRootOptions, WalkOptions } from "./types";
