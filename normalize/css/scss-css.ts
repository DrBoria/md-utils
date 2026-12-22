// packages/utils/normalize/css/scss-css.ts (stateless, 0 dependencies on ESLint/DB)
//
// An SCSS declaration list read as declarations (§2.6, the SCSS row): SCSS is CSS
// with extensions, and the extension the normal form cares about is the value's
// KIND — `canonicalizeCssValue` already answers dimension / hash / keyword / number /
// percentage / expr, and an SCSS interpolation (`#{$var}`) is not a plain value, so
// it is read as `expr`. The declarations themselves are read with the same grammar,
// `sourceDialect: "scss"`.
//
// Scope (§2.6): ONE declaration list — the `prop: value` lines inside a block. Nesting,
// mixins (`@include`) and variables are the caller's business: this codec reads what
// the source DECLARED, not what the preprocessor expands.

import type { CanonicalCssDecl } from "./canonical-css";
import { canonicalizeDeclaration, splitTopLevelDeclarations } from "./canonical-css";

/** The declarations an SCSS declaration list writes (§2.6, the SCSS row). */
export function scssToCssDecls(text: string, elementPath = ""): CanonicalCssDecl[] {
	const decls: CanonicalCssDecl[] = [];
	for (const statement of splitTopLevelDeclarations(stripComments(text))) {
		const colon = statement.indexOf(":");
		if (colon === -1) continue; // a comment remnant or a stray token: no declaration
		const prop = statement.slice(0, colon).trim();
		const rawText = statement.slice(colon + 1).trim();
		if (prop.length === 0) continue;
		decls.push(canonicalizeDeclaration(prop, rawText, "scss", elementPath));
	}
	return decls;
}

/** Line (double-slash) and block (slash-star) comments carry no declaration. */
const stripComments = (text: string): string =>
	text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");