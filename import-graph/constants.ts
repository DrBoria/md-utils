// THE EXTENSION → SCRIPT KIND TABLE. TypeScript picks a script kind for a file
// from its name; the mapping is TypeScript's own, not a caller's policy, so it
// lives here as a dictionary rather than inline in the parser.

/** The `ts.ScriptKind` names this package selects by file extension. */
type ScriptKindName = "TS" | "TSX" | "JS" | "JSX" | "JSON";

/** Which script kind a file extension selects; anything unlisted is plain `TS`. */
const SCRIPT_KIND_BY_EXTENSION: Readonly<Record<string, ScriptKindName>> = {
	".tsx": "TSX",
	".jsx": "JSX",
	".js": "JS",
	".mjs": "JS",
	".cjs": "JS",
	".json": "JSON",
};

export { SCRIPT_KIND_BY_EXTENSION };
export type { ScriptKindName };
