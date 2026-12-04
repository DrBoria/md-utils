// A SYNTAX TREE, NO PROGRAM. Callers that need shapes in one file — an exported
// name, a decorator, a call — want `ts.createSourceFile`, not a `Program`: a
// program pulls in lib.d.ts, module resolution and every import, which is the
// whole cost a per-file index is trying to avoid. `createSourceFile` parses one
// string and stops.
//
// TYPESCRIPT IS A PEER, LOADED LAZILY. It is not a dependency of this package (not
// every consumer wants a parser), so the module is required on first call from the
// consumer's own install — the tool that calls `parseTs` is the tool that ships
// TypeScript. The type import is erased at build time and costs nothing at runtime.
import { createRequire } from "node:module";
import type * as TypeScript from "typescript";
import type { SourceFile } from "typescript";

import { SCRIPT_KIND_BY_EXTENSION } from "./constants";

/** The parser module as it is used here; the rest of its surface is not ours. */
type TsModule = typeof TypeScript;

const requireTs = (): TsModule => createRequire(import.meta.url)("typescript") as TsModule;

/** The extension of `fileName`, lowercased, or an empty string when it has none. */
const extensionOf = (fileName: string): string => {
	const dot = fileName.lastIndexOf(".");

	return dot === -1 ? "" : fileName.slice(dot).toLowerCase();
};

/** The script kind TypeScript would pick for `fileName` in a project. */
const scriptKindOf = (ts: TsModule, fileName: string): number => {
	const kind = SCRIPT_KIND_BY_EXTENSION[extensionOf(fileName)] ?? "TS";

	return ts.ScriptKind[kind];
};

/**
 * Parse one file's text into a `SourceFile`. `fileName` decides the script kind
 * (TS, TSX, JS, JSX, JSON) and is what diagnostics report; nothing is read from
 * disk and no other file is resolved.
 */
export function parseTs(text: string, fileName: string): SourceFile {
	const ts = requireTs();

	return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false, scriptKindOf(ts, fileName));
}

/** The lazily loaded parser, for the sibling modules that read syntax themselves. */
export { requireTs };
export type { TsModule };
