// packages/utils/normalize/css/styled-css.ts (stateless, 0 dependencies on ESLint/DB)
//
// A styled-components template read as a declaration list (§2.6, the styled row):
// `` styled.section`padding: 18px; ${themeMixin}` `` — the declarations inside the
// template body are the declarations this component writes. The body is CSS with
// holes: a template hole (`${…}`) is not a CSS value yet, so its declaration is
// typed `expr` with `isThemeExpr: true`; the other declarations are canonicalized by
// the same grammar (`canonicalizeCssValue`).
//
// The codec returns the declarations of ONE template body and the relations of the
// piece: `call`/`styles` to `styled.<tag>`, `assign` per declaration and `read` per
// template hole that reads another piece's value.

import type { CanonicalCssDecl } from "./canonical-css";
import { canonicalizeDeclaration, splitTopLevelDeclarations } from "./canonical-css";
import { spanOfText } from "../span";
import type { OriginPosition, PieceResult, Relation } from "../types";

const lineAt = (text: string, index: number, startLine: number): number => {
	let line = startLine;
	for (let i = 0; i < index; i += 1) {
		if (text[i] === "\n") line += 1;
	}
	return line;
};

const styledTargetOf = (elementPath: string): string =>
	elementPath.length === 0 ? "styled" : elementPath.startsWith("styled.") ? elementPath : `styled.${elementPath}`;

const pathPattern = /^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*$/;

/** The read target written in a template hole, or null when the hole reads no path. */
const holePathOf = (inner: string): string | null => {
	const arrow = inner.lastIndexOf("=>");
	const expression = (arrow === -1 ? inner : inner.slice(arrow + 2)).trim().replace(/^\((.*)\)$/, "$1").trim();
	const direct = expression.match(/^([A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*)$/);
	if (direct !== null) return direct[1] ?? null;
	const dotted = expression.match(/[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)+/);
	return dotted === null ? null : dotted[0];
};

const holeReadsOf = (text: string, startLine: number): readonly Relation[] => {
	const reads: Relation[] = [];
	let index = 0;
	while (index < text.length) {
		const open = text.indexOf("${", index);
		if (open === -1) break;
		let depth = 1;
		let cursor = open + 2;
		while (cursor < text.length && depth > 0) {
			const char = text[cursor];
			if (char === "{") depth += 1;
			else if (char === "}") depth -= 1;
			cursor += 1;
		}
		const inner = text.slice(open + 2, Math.max(open + 2, cursor - 1));
		const target = holePathOf(inner);
		if (target !== null && pathPattern.test(target)) {
			reads.push({ from: "", kind: "read", subkind: null, target, line: lineAt(text, open, startLine) });
		}
		index = cursor;
	}
	return reads;
};

/**
 * A styled-components template body read as declarations (§2.6, the styled row).
 * Returns the canonical declarations and the relations of the piece (`from` is the
 * piece's local key when the caller passes it). `base` is the place `text[0]`
 * begins in the source file (0-based line and column), so every declaration carries
 * the span of the whole written declaration (`property: value`) in the file.
 */
export function styledTemplateToCssDecls(
	text: string,
	elementPath = "",
	from = "",
	base: OriginPosition = { line: 0, column: 0 },
): PieceResult<CanonicalCssDecl[]> {
	const decls: CanonicalCssDecl[] = [];
	const relations: Relation[] = [
		{
			from,
			kind: "call",
			subkind: "styles",
			target: styledTargetOf(elementPath),
			line: base.line,
		},
	];
	let search = 0;
	for (const statement of splitTopLevelDeclarations(text)) {
		const colon = statement.indexOf(":");
		if (colon === -1) continue;
		const prop = statement.slice(0, colon).trim();
		const rawText = statement.slice(colon + 1).trim();
		if (prop.length === 0) continue;
		let offset = text.indexOf(statement, search);
		if (offset === -1) offset = text.indexOf(statement);
		if (offset !== -1) search = offset + statement.length;
		const leading = statement.length - statement.trimStart().length;
		const propStart = offset === -1 ? 0 : offset + leading;
		const declEnd = offset === -1 ? propStart + prop.length : offset + statement.trimEnd().length;
		const origin = spanOfText(text, propStart, declEnd, base);
		decls.push(canonicalizeDeclaration(prop, rawText, "styled-components", elementPath, undefined, origin));
		relations.push({ from, kind: "assign", subkind: null, target: prop, line: origin.line });
	}
	for (const read of holeReadsOf(text, base.line)) {
		relations.push({ ...read, from });
	}
	return { canonical: decls, relations };
}
