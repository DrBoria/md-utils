// packages/utils/normalize/css/canonical-css.ts (stateless, 0 dependencies on ESLint/DB)
//
// The canonical CSS declaration (the unified document, §2.4) and two pure functions over it.
// The value kind and the property's admissibility are decided by the CSS grammar (css-tree) — not by a list
// in code (§1.3): the kind comes from the parsed node (parse → Value → Dimension/Number/…),
// the named-color name — from the grammar's dictionary (matchProperty). The functions hold no
// domain names and know no product: they can be taken into any project (level 1, §1.2).

import { lookupOf } from "../../collection/lookup";
import { loadRuntimeModule } from "../runtime";
import type { OriginSpan } from "../types";

/**
 * The CSS value kind (§2.4): the result of a question to the grammar, not a list in code.
 */
export type CssValueKind =
	| "dimension"
	| "hash"
	| "number"
	| "percentage"
	| "keyword"
	| "shadow"
	| "expr";

/**
 * The source dialect of the value (§2.4, field `sourceDialect`).
 */
export type CssSourceDialect = "css" | "scss" | "styled-components" | "tailwind";

/**
 * The canonicalization result of one value: kind, numbers and units, color, theme-expression.
 */
export interface CanonicalCssValue {
	readonly kind: CssValueKind;
	readonly canonicalNumeric: number | null;
	readonly canonicalUnit: string | null;
	readonly canonicalHex: string | null;
	readonly isThemeExpr: boolean;
}

/**
 * The normal form of one CSS declaration (§2.4).
 */
export interface CanonicalCssDecl {
	readonly elementPath: string;
	readonly prop: string;
	readonly rawText: string;
	readonly kind: CssValueKind;
	readonly canonicalNumeric: number | null; // "1em" -> 16, "16px" -> 16, "18px" -> 18
	readonly canonicalUnit: string | null;
	readonly canonicalHex: string | null; // "#1a1a1aff"
	readonly isThemeExpr: boolean;
	readonly sourceDialect: CssSourceDialect;
	readonly sourceToken?: string;
	/** Back-reference to the written declaration: the span of the whole
	 *  declaration (`property: value`), 0-based, the end exclusive (§2.5, §5.0).
	 *  A codec that has no position for it (a Tailwind class has only the
	 *  element's line) leaves the span a line. */
	readonly origin: OriginSpan;
}

// --- slice of css-tree the facet reads -------------------------------------------
//
// css-tree ships no declarations, so its surface is modelled here once; the
// grammar it asks for a verdict: parse a value into a node, and ask the property
// matcher whether a value fits a property.

interface CssNode {
	readonly type: string;
	readonly name?: string;
	readonly value?: string;
	readonly unit?: string | null;
	readonly children?: CssNodeList | null;
}

interface CssNodeList {
	readonly first: CssNode | null;
	readonly forEach: (visit: (node: CssNode) => void) => void;
}

interface CssTreeGrammar {
	readonly parse: (text: string, options?: { readonly context?: string }) => CssNode;
	readonly lexer: {
		readonly matchProperty: (property: string, value: string) => { readonly error: unknown };
	};
}

let grammar: CssTreeGrammar | null = null;
const loadGrammar = (): CssTreeGrammar => {
	if (grammar === null) {
		grammar = loadRuntimeModule<CssTreeGrammar>("css-tree");
	}
	return grammar;
};

// The property asked for the shadow shape: the grammar's own word for "a shadow
// value", not a name in a list (§1.3).
const SHADOW_PROBE_PROPERTY = "box-shadow";

// The initial font size of CSS: the base for `em`/`rem` -> px equivalence
// (§2.4: "1em" and "16px" are one node). A consumer that knows the root size
// can rescale the result; the normal form stays in px.
const BASE_FONT_SIZE_PX = 16;

/**
 * The kind of one CSS value, from the grammar only.
 *
 * - the theme expression `${…}` (a template hole is not a CSS value yet) -> `expr`,
 *   `isThemeExpr = true`;
 * - a dimension -> `dimension`, with `em`/`rem` canonically converted to px by the
 *   base font size (§2.5, stage 1: `1em` and `16px` are one node);
 * - a percentage -> `percentage`; a bare number -> `number`;
 * - a hash -> `hash` with `canonicalHex` in `#rrggbbaa`;
 * - a multi-part value the grammar types as a shadow -> `shadow` with the color
 *   part's hex when the shadow carries a color;
 * - any other value -> `expr` (function, operator chain, unknown shape).
 */
export function canonicalizeCssValue(
	rawText: string,
	_dialect: CssSourceDialect
): CanonicalCssValue {
	const trimmed = rawText.trim();

	// A theme expression: a template hole is not a CSS value yet.
	if (trimmed.startsWith("${") && trimmed.endsWith("}")) {
		return {
			kind: "expr",
			canonicalNumeric: null,
			canonicalUnit: null,
			canonicalHex: null,
			isThemeExpr: true,
		};
	}

	let node: CssNode;
	try {
		node = loadGrammar().parse(trimmed, { context: "value" });
	} catch {
		return exprOf(trimmed);
	}

	// The parse always yields a `Value`; the shape of its children decides the kind.
	if (node.type === "Value") {
		return fromValueChildren(node.children, trimmed);
	}

	return exprOf(trimmed);
}

/**
 * The shorthand→longhand readings of the CSS facet (§2.4): a declaration written
 * under a shorthand is canonically read as the longhand it sets. `background` sets
 * the colour of the element's background; the longhand the comparison names is
 * `background-color` (§5, Example 1: styled `background: #f0f0f0` and Tailwind
 * `bg-[#fafafa]` → `background-color: #fafafa` are one property under one key,
 * `prop:background-color`). One declaration; nothing else reads it.
 */
const SHORTHAND_READINGS: Readonly<Record<string, string>> = {
	background: "background-color",
};

/**
 * The canonical property of one declaration: the shorthand reading when the
 * grammar accepts the written value for the longhand (`background: <color>` →
 * `background-color`; `background: url(…)` is not a colour, stays written), else
 * the property as written. The grammar answers which value a property accepts —
 * no list of values lives here.
 */
function canonicalPropFor(prop: string, rawText: string): string {
	const longhand = lookupOf(SHORTHAND_READINGS, prop);
	if (longhand === undefined) return prop;
	if (loadGrammar().lexer.matchProperty(longhand, rawText.trim()).error !== null) return prop;

	return longhand;
}

/**
 * The canonical normal form of one declaration (§2.4): property, raw text, element
 * path, dialect — and the value analysis of `canonicalizeCssValue`. `sourceToken`
 * keeps the token the source wrote when the declaration was read from a tokenized
 * form (a Tailwind class), so the original spelling survives alongside the value.
 */
export function canonicalizeDeclaration(
	prop: string,
	rawText: string,
	dialect: CssSourceDialect,
	elementPath: string,
	sourceToken?: string,
	origin: OriginSpan = { line: 0 }
): CanonicalCssDecl {
	const value = canonicalizeCssValue(rawText, dialect);
	return {
		elementPath,
		prop: canonicalPropFor(prop, rawText),
		rawText,
		kind: value.kind,
		canonicalNumeric: value.canonicalNumeric,
		canonicalUnit: value.canonicalUnit,
		canonicalHex: value.canonicalHex,
		isThemeExpr: value.isThemeExpr,
		sourceDialect: dialect,
		origin,
		...(sourceToken === undefined ? {} : { sourceToken }),
	};
}

/**
 * The declarations a declaration list writes: the text split into units at the
 * top-level `;`. A `;` inside a parenthesis or a template hole (`${…}`, as styled
 * components and SCSS interpolation write) is part of its value, not a boundary.
 * Returns the units, each trimmed of surrounding whitespace but NOT cut at a newline
 * (a declaration spans lines).
 */
export function splitTopLevelDeclarations(text: string): readonly string[] {
	const statements: string[] = [];
	let current = "";
	let depth = 0; // `(`/`${` nesting depth
	for (let i = 0; i < text.length; i++) {
		const char = text[i] ?? "";
		if (char === "$" && text[i + 1] === "{") {
			depth++;
		} else if (char === "}" && depth > 0) {
			depth--;
		} else if (char === "(") {
			depth++;
		} else if (char === ")") {
			depth = Math.max(0, depth - 1);
		} else if (char === ";" && depth === 0) {
			if (current.trim().length > 0) statements.push(current);
			current = "";
			continue;
		}
		current += char;
	}
	if (current.trim().length > 0) statements.push(current);
	return statements;
}

// --- value shape -----------------------------------------------------------------

const walkChildren = (list: CssNodeList | null | undefined, visit: (node: CssNode) => void): void => {
	if (list === null || list === undefined) return;
	list.forEach(visit);
};

const childTypeList = (children: CssNodeList | null | undefined): CssNode[] => {
	const nodes: CssNode[] = [];
	walkChildren(children, node => nodes.push(node));
	return nodes;
};

const fromValueChildren = (children: CssNodeList | null | undefined, rawText: string): CanonicalCssValue => {
	const nodes = childTypeList(children);
	if (nodes.length === 0) return exprOf(rawText);

	// Multi-part: a shadow — asked of the grammar, not a list of names.
	if (nodes.length > 1) {
		if (grammarAccepts(SHADOW_PROBE_PROPERTY, rawText)) {
			const colorHex = firstColorHexOf(nodes);
			return {
				kind: "shadow",
				canonicalNumeric: null,
				canonicalUnit: null,
				canonicalHex: colorHex,
				isThemeExpr: false,
			};
		}
		return exprOf(rawText);
	}

	const only = nodes[0] as CssNode;
	switch (only.type) {
		case "Dimension":
			return dimensionOf(only.value ?? "0", only.unit ?? "");
		case "Number":
			return { kind: "number", canonicalNumeric: numberValue(only.value), canonicalUnit: null, canonicalHex: null, isThemeExpr: false };
		case "Percentage":
			return { kind: "percentage", canonicalNumeric: numberValue(only.value), canonicalUnit: "%", canonicalHex: null, isThemeExpr: false };
		case "Hash": {
			const hex = hexOf(only.value ?? "");
			return hex === null ? exprOf(rawText) : { kind: "hash", canonicalNumeric: null, canonicalUnit: null, canonicalHex: hex, isThemeExpr: false };
		}
		case "Identifier":
			return identifierOf();
		case "Function":
			return functionOf(only, rawText);
		default:
			return exprOf(rawText);
	}
};

/**
 * A dimension's canonical number. The em/rem conversion multiplies by the base
 * font size: a finite value can overflow there, and the product is checked so the
 * record's number stays FINITE or `null` — a dimension without a finite number
 * compares as `unavailable`, never with a value outside [0, 1].
 */
const dimensionOf = (value: string, unit: string): CanonicalCssValue => {
	const numeric = numberValue(value);
	if (numeric === null) {
		return { kind: "dimension", canonicalNumeric: null, canonicalUnit: unit === "" ? null : unit, canonicalHex: null, isThemeExpr: false };
	}
	const lower = unit.toLowerCase();
	if (lower === "em" || lower === "rem") {
		const scaled = numeric * BASE_FONT_SIZE_PX;
		if (!Number.isFinite(scaled)) {
			return { kind: "dimension", canonicalNumeric: null, canonicalUnit: "px", canonicalHex: null, isThemeExpr: false };
		}
		return { kind: "dimension", canonicalNumeric: scaled, canonicalUnit: "px", canonicalHex: null, isThemeExpr: false };
	}
	return { kind: "dimension", canonicalNumeric: numeric, canonicalUnit: unit === "" ? null : unit, canonicalHex: null, isThemeExpr: false };
};

const identifierOf = (): CanonicalCssValue => {
	// A named color is a keyword of the color family; the grammar's dictionary says
	// so, not a list in this code. Its hex is not computed — the grammar has no
	// name->rgb map, and building a color list here is forbidden (§1.3).
	return { kind: "keyword", canonicalNumeric: null, canonicalUnit: null, canonicalHex: null, isThemeExpr: false };
};

const functionOf = (node: CssNode, rawText: string): CanonicalCssValue => {
	const name = (node.name ?? "").toLowerCase();
	const colors = childTypeList(node.children).filter(child => child.type === "Number" || child.type === "Dimension");
	if (colors.length >= 3 && (name === "rgb" || name === "rgba")) {
		const hex = rgbFunctionHex(colors);
		return { kind: "hash", canonicalNumeric: null, canonicalUnit: null, canonicalHex: hex, isThemeExpr: false };
	}
	return exprOf(rawText);
};

// --- grammar verdicts -------------------------------------------------------------

/**
 * Does this value fit a property's vocabulary? The probe is the property itself:
 * `matchProperty` answers with the grammar's own verdict (§2.3: the grammar, not
 * a list of names, decides what a property accepts).
 */
const grammarAccepts = (property: string, rawText: string): boolean => {
	const g = loadGrammar();
	return g.lexer.matchProperty(property, rawText).error === null;
};

/** The hex of the first color-carrying part of a multi-part value (a shadow), else null. */
const firstColorHexOf = (nodes: readonly CssNode[]): string | null => {
	for (const node of nodes) {
		if (node.type === "Hash") {
			const hex = hexOf(node.value ?? "");
			if (hex !== null) return hex;
		}
	}
	return null;
};

/** The hex of a functional color: its numeric arguments (r, g, b[, alpha]). */
const rgbFunctionHex = (args: readonly CssNode[]): string | null => {
	if (args.length < 3) return null;
	const channels = args.slice(0, 3).map(node => channel(node.value));
	if (channels.some(channel => channel === null)) return null;
	const [r, g, b] = channels as [number, number, number];
	const hasAlpha = args.length >= 4;
	const alpha = hasAlpha ? channel(args[3]?.value, true) : null;
	return hexOfChannels(r, g, b, alpha);
};

/** A numeric channel of a color function; alpha fractions are 0..1, channels 0..255. */
const channel = (value: string | undefined, alpha = false): number | null => {
	if (value === undefined) return null;
	const parsed = Number.parseFloat(value);
	if (!Number.isFinite(parsed)) return null;
	return alpha ? Math.round(clamp01(parsed) * 255) : Math.round(clampByte(parsed));
};

const clampByte = (n: number): number => Math.max(0, Math.min(255, n));
const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/** `#rrggbb`/`#rgb` padded to `#rrggbbaa`; alpha `null` -> opaque. */
const hexOfChannels = (r: number, g: number, b: number, alpha: number | null): string => {
	const two = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
	const a = alpha === null ? "ff" : two(alpha);
	return `#${two(r)}${two(g)}${two(b)}${a}`;
};

/** A hash literal to `#rrggbbaa`; `null` when it is not a hex color. */
const hexOf = (raw: string): string | null => {
	const hex = raw.toLowerCase();
	if (!/^[0-9a-f]+$/.test(hex)) return null;
	if (hex.length === 3) {
		return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}ff`;
	}
	if (hex.length === 6) return `#${hex}ff`;
	if (hex.length === 8) return `#${hex}`;
	return `#${hex}`;
};

/**
 * The number of a numeric value, `null` when the text carries none or carries one
 * that is not finite: the normalizer contract is a FINITE number or `null`, so
 * `NaN` or `Infinity` never reaches a record (the matcher turns both into
 * `unavailable`).
 */
const numberValue = (value: string | undefined): number | null => {
	if (value === undefined) return 0;
	const parsed = Number.parseFloat(value);
	return Number.isFinite(parsed) ? parsed : null;
};

const exprOf = (_rawText: string): CanonicalCssValue => ({
	kind: "expr",
	canonicalNumeric: null,
	canonicalUnit: null,
	canonicalHex: null,
	isThemeExpr: false,
});
