// packages/utils/normalize/css/tailwind-css.ts (stateless, 0 dependencies on ESLint/DB)
//
// A Tailwind class token read as a declaration (§2.6, the Tailwind row):
// `className="flex p-[14px] text-[#0d0d0d]"` is one declaration per token, read
// here in the CSS facet. Each token becomes a `CanonicalCssDecl` with
// `sourceDialect: "tailwind"` and `sourceToken` keeping the class the source wrote.
//
// The value's KIND is never read here: `canonicalizeCssValue` already asks the
// css-tree grammar and answers dimension / hash / keyword / number / percentage
// (§2.4). This codec only supplies the utility reading §2.6 gives — the property a
// token SETS (`p-[14px]` → `padding: 14px`, `bg-[#fafafa]` → `background-color:
// #fafafa`, `flex` → `display: flex`, `gap-[10px]` → `gap: 10px`, `cursor-pointer`
// → `cursor: pointer`, `opacity-95` → `opacity: 0.95`). A token the reading does
// not know stays a token: no declaration, no guess (§2.6).

import { lookupOf } from "./../../collection/lookup";
import type { CanonicalCssDecl } from "./canonical-css";
import { canonicalizeCssValue, canonicalizeDeclaration } from "./canonical-css";
import type { PieceResult, Relation } from "./../types";

// The Tailwind default spacing scale of v4 is dynamic: a bare number `n` is
// `n * 0.25rem` (the `--spacing` variable's default). Only the Tailwind
// vocabulary lives here — no project value.
const SPACING_STEP_REM = 0.25;

const FONT_SIZES: Readonly<Record<string, string>> = {
	xs: "0.75rem",
	sm: "0.875rem",
	base: "1rem",
	lg: "1.125rem",
	xl: "1.25rem",
	"2xl": "1.5rem",
	"3xl": "1.875rem",
	"4xl": "2.25rem",
	"5xl": "3rem",
	"6xl": "3.75rem",
	"7xl": "4.5rem",
	"8xl": "6rem",
	"9xl": "8rem",
};

const FONT_WEIGHTS: Readonly<Record<string, string>> = {
	thin: "100",
	extralight: "200",
	light: "300",
	normal: "400",
	medium: "500",
	semibold: "600",
	bold: "700",
	extrabold: "800",
	black: "900",
};

const RADIUS_SIZES: Readonly<Record<string, string>> = {
	none: "0",
	xs: "0.125rem",
	sm: "0.25rem",
	md: "0.375rem",
	lg: "0.5rem",
	xl: "0.75rem",
	"2xl": "1rem",
	"3xl": "1.5rem",
	full: "9999px",
};

const SHADOWS: Readonly<Record<string, string>> = {
	sm: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
	md: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
	lg: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
	xl: "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
	"2xl": "0 25px 50px -12px rgb(0 0 0 / 0.25)",
	none: "none",
};

const ALIGN_WORDS: Readonly<Record<string, string>> = {
	start: "flex-start",
	end: "flex-end",
	between: "space-between",
	around: "space-around",
	evenly: "space-evenly",
	stretch: "stretch",
	center: "center",
	baseline: "baseline",
};

// The property a token head sets: the property word is the head itself unless
// listed here (`p` → padding, `bg` → background-color, …).
const HEAD_PROPERTY: Readonly<Record<string, string>> = {
	p: "padding",
	px: "padding-inline",
	py: "padding-block",
	pt: "padding-top",
	pb: "padding-bottom",
	pl: "padding-left",
	pr: "padding-right",
	ps: "padding-inline-start",
	pe: "padding-inline-end",
	m: "margin",
	mx: "margin-inline",
	my: "margin-block",
	mt: "margin-top",
	mb: "margin-bottom",
	ml: "margin-left",
	mr: "margin-right",
	ms: "margin-inline-start",
	me: "margin-inline-end",
	gap: "gap",
	"gap-x": "column-gap",
	"gap-y": "row-gap",
	w: "width",
	h: "height",
	"min-w": "min-width",
	"min-h": "min-height",
	"max-w": "max-width",
	"max-h": "max-height",
	inset: "inset",
	"inset-x": "inset-inline",
	"inset-y": "inset-block",
	top: "top",
	right: "right",
	bottom: "bottom",
	left: "left",
	z: "z-index",
	tracking: "letter-spacing",
	leading: "line-height",
	rounded: "border-radius",
	shadow: "box-shadow",
	bg: "background-color",
	cursor: "cursor",
	opacity: "opacity",
	duration: "transition-duration",
	delay: "transition-delay",
	order: "order",
};

const VALUELESS_UTILITIES: Readonly<Record<string, { readonly prop: string; readonly value: string }>> = {
	flex: { prop: "display", value: "flex" },
	"inline-flex": { prop: "display", value: "inline-flex" },
	grid: { prop: "display", value: "grid" },
	"inline-grid": { prop: "display", value: "inline-grid" },
	block: { prop: "display", value: "block" },
	"inline-block": { prop: "display", value: "inline-block" },
	inline: { prop: "display", value: "inline" },
	hidden: { prop: "display", value: "none" },
	relative: { prop: "position", value: "relative" },
	absolute: { prop: "position", value: "absolute" },
	fixed: { prop: "position", value: "fixed" },
	sticky: { prop: "position", value: "sticky" },
	static: { prop: "position", value: "static" },
	truncate: { prop: "text-overflow", value: "ellipsis" },
	uppercase: { prop: "text-transform", value: "uppercase" },
	lowercase: { prop: "text-transform", value: "lowercase" },
	capitalize: { prop: "text-transform", value: "capitalize" },
	italic: { prop: "font-style", value: "italic" },
	underline: { prop: "text-decoration-line", value: "underline" },
	"line-through": { prop: "text-decoration-line", value: "line-through" },
	"no-underline": { prop: "text-decoration-line", value: "none" },
	"flex-col": { prop: "flex-direction", value: "column" },
	"flex-row": { prop: "flex-direction", value: "row" },
	"flex-col-reverse": { prop: "flex-direction", value: "column-reverse" },
	"flex-row-reverse": { prop: "flex-direction", value: "row-reverse" },
	"flex-wrap": { prop: "flex-wrap", value: "wrap" },
	"flex-nowrap": { prop: "flex-wrap", value: "nowrap" },
	"flex-wrap-reverse": { prop: "flex-wrap", value: "wrap-reverse" },
	"items-center": { prop: "align-items", value: "center" },
	"items-start": { prop: "align-items", value: "flex-start" },
	"items-end": { prop: "align-items", value: "flex-end" },
	"justify-center": { prop: "justify-content", value: "center" },
	"justify-start": { prop: "justify-content", value: "flex-start" },
	"justify-end": { prop: "justify-content", value: "flex-end" },
	"justify-between": { prop: "justify-content", value: "space-between" },
	"justify-around": { prop: "justify-content", value: "space-around" },
	"justify-evenly": { prop: "justify-content", value: "space-evenly" },
	"overflow-hidden": { prop: "overflow", value: "hidden" },
	"overflow-x-hidden": { prop: "overflow-x", value: "hidden" },
	"overflow-y-hidden": { prop: "overflow-y", value: "hidden" },
	"overflow-visible": { prop: "overflow", value: "visible" },
	"overflow-auto": { prop: "overflow", value: "auto" },
	"whitespace-pre-wrap": { prop: "white-space", value: "pre-wrap" },
	"whitespace-nowrap": { prop: "white-space", value: "nowrap" },
	"break-all": { prop: "word-break", value: "break-all" },
	"break-words": { prop: "overflow-wrap", value: "break-word" },
	"resize-none": { prop: "resize", value: "none" },
	"pointer-events-none": { prop: "pointer-events", value: "none" },
	"select-none": { prop: "user-select", value: "none" },
	"object-cover": { prop: "object-fit", value: "cover" },
	"object-contain": { prop: "object-fit", value: "contain" },
	"ease-in-out": { prop: "transition-timing-function", value: "cubic-bezier(0.4, 0, 0.2, 1)" },
	"ease-linear": { prop: "transition-timing-function", value: "linear" },
	"ease-in": { prop: "transition-timing-function", value: "cubic-bezier(0.4, 0, 1, 1)" },
	"ease-out": { prop: "transition-timing-function", value: "cubic-bezier(0, 0, 0.2, 1)" },
	"transition-all": { prop: "transition-property", value: "all" },
	transition: { prop: "transition-property", value: "color, background-color, border-color, text-decoration-color, fill, stroke, opacity, box-shadow, transform, filter, backdrop-filter" },
};

/** The structural reading of a token: the utility part after the last variant `:`. */
interface TokenStructure {
	readonly utility: string;
	readonly head: string;
	readonly rest: string;
	readonly arbitrary: string | null;
	readonly negative: boolean;
}

/**
 * `md:hover:p-[13px]` → { utility: "p-[13px]", head: "p", arbitrary: "13px" }.
 * The arbitrary `[…]` content is kept whole; `_` is the token's space separator, so
 * `shadow-[0_1px_2px_#00000018]` reads as `0 1px 2px #00000018`.
 */
const structureOf = (token: string): TokenStructure => {
	let rawToken = token.trim();
	if (rawToken.startsWith("!")) rawToken = rawToken.slice(1);
	const colon = rawToken.lastIndexOf(":");
	let utility = colon === -1 ? rawToken : rawToken.slice(colon + 1);
	let negative = false;
	if (utility.startsWith("-")) {
		negative = true;
		utility = utility.slice(1);
	}
	const open = utility.indexOf("[");
        if (open !== -1 && utility.endsWith("]")) {
                const prefix = utility.slice(0, open).replace(/-$/, "");
                const dash = prefix.indexOf("-");
                let head = dash === -1 ? prefix : prefix.slice(0, dash);
                let rest = dash === -1 ? "" : prefix.slice(dash + 1);
                if (rest.length > 0 && ["gap", "inset", "min", "max"].includes(head)) {
                        head = `${head}-${rest}`;
                        rest = "";
                }
                return {
                        utility,
                        head,
                        rest,
                        arbitrary: utility.slice(open + 1, -1).replace(/_/g, " "),
                        negative,
                };
        }
	const dash = utility.indexOf("-");
	if (dash === -1) {
		return { utility, head: utility, rest: "", arbitrary: null, negative };
	}
	const head = utility.slice(0, dash);
	const rest = utility.slice(dash + 1);
	const secondDash = utility.indexOf("-", dash + 1);
	const twoPartHead = head === "gap" || head === "inset" || head === "min" || head === "max" ? utility.slice(0, secondDash) : null;
	if (twoPartHead !== null && secondDash !== -1) {
		return { utility, head: twoPartHead, rest: utility.slice(secondDash + 1), arbitrary: null, negative };
	}
	return { utility, head, rest, arbitrary: null, negative };
};

const formatNumber = (value: number): string => {
	if (!Number.isFinite(value)) return "0";
	const text = value.toFixed(4).replace(/\.?0+$/, "");
	return text === "-0" ? "0" : text;
};

const isDigit = (ch: string): boolean => ch >= "0" && ch <= "9";

/** `^\d+(?:\.\d+)?$` without a backtracking regular expression. */
const isUnsignedDecimal = (text: string): boolean => {
	let index = 0;
	while (index < text.length && isDigit(text.charAt(index))) index += 1;
	if (index === 0) return false;
	if (index === text.length) return true;
	if (text.charAt(index) !== ".") return false;
	index += 1;
	const fractionStart = index;
	while (index < text.length && isDigit(text.charAt(index))) index += 1;
	return index > fractionStart && index === text.length;
};

/** `^-?\d+(?:\.\d+)?$` without a backtracking regular expression. */
const isSignedDecimal = (text: string): boolean =>
	text.startsWith("-") ? isUnsignedDecimal(text.slice(1)) : isUnsignedDecimal(text);

/** A spacing value: arbitrary as written, a bare number by the v4 scale, keywords kept. */
const spacingValue = (structure: TokenStructure, allowKeywords = true): string | null => {
	if (structure.arbitrary !== null) return structure.negative && !structure.arbitrary.startsWith("-") ? `-${structure.arbitrary}` : structure.arbitrary;
	const rest = structure.rest;
	if (isSignedDecimal(rest)) {
		const number = Number(rest);
		if (number === 0) return "0";
		const rem = number * SPACING_STEP_REM;
		return `${structure.negative ? "-" : ""}${formatNumber(rem)}rem`;
	}
	const fraction = /^(\d+)\/(\d+)$/.exec(rest);
	if (fraction !== null) {
		const numerator = Number(fraction[1]);
		const denominator = Number(fraction[2]);
		if (denominator !== 0) return `${formatNumber((numerator / denominator) * 100)}%`;
	}
	if (!allowKeywords) return null;
	const keywords: Readonly<Record<string, string>> = {
		auto: "auto",
		full: "100%",
		screen: "100vh",
		min: "min-content",
		max: "max-content",
		fit: "fit-content",
		px: "1px",
	};
	return lookupOf(keywords, rest) ?? null;
};

const opacityValue = (structure: TokenStructure): string => {
        if (structure.arbitrary !== null) return structure.arbitrary;
        const number = Number(structure.rest);
        if (!Number.isFinite(number)) return structure.rest;
        if (number === 0) return "0";
        return formatNumber(number / 100);
};

const borderReading = (structure: TokenStructure): { prop: string; value: string } | null => {
	if (structure.utility === "border") return { prop: "border-width", value: "1px" };
	if (structure.rest === "none") return { prop: "border-style", value: "none" };
	if (structure.arbitrary !== null) {
		const kind = canonicalizeCssValue(structure.arbitrary, "tailwind").kind;
		if (kind === "hash") return { prop: "border-color", value: structure.arbitrary };
		if (kind === "dimension") return { prop: "border-width", value: structure.arbitrary };
		return { prop: "border-color", value: structure.arbitrary };
	}
	if (isUnsignedDecimal(structure.rest)) return { prop: "border-width", value: `${structure.rest}px` };
	return { prop: "border-color", value: structure.rest };
};

const textReading = (structure: TokenStructure): { prop: string; value: string } | null => {
	if (structure.arbitrary !== null) {
		const kind = canonicalizeCssValue(structure.arbitrary, "tailwind").kind;
		return { prop: kind === "hash" ? "color" : "font-size", value: structure.arbitrary };
	}
	const rest = structure.rest;
	const align: Readonly<Record<string, string>> = {
		left: "left",
		center: "center",
		right: "right",
		justify: "justify",
		start: "start",
		end: "end",
	};
	if (lookupOf(align, rest) !== undefined) return { prop: "text-align", value: rest };
	const size = lookupOf(FONT_SIZES, rest);
	if (size !== undefined) return { prop: "font-size", value: size };
	if (isUnsignedDecimal(rest)) return { prop: "font-size", value: spacingValue(structure) ?? rest };
	return { prop: "color", value: rest };
};

const fontReading = (structure: TokenStructure): { prop: string; value: string } | null => {
	const weight = lookupOf(FONT_WEIGHTS, structure.rest);
	if (weight !== undefined) return { prop: "font-weight", value: weight };
	if (structure.rest === "sans" || structure.rest === "serif" || structure.rest === "mono") {
		return { prop: "font-family", value: structure.rest };
	}
	return null;
};

const genericReading = (structure: TokenStructure): { prop: string; value: string } | null => {
	const valueless = lookupOf(VALUELESS_UTILITIES, structure.utility) ?? lookupOf(VALUELESS_UTILITIES, structure.head);
	if (valueless !== undefined && structure.rest === "") {
		return { prop: valueless.prop, value: structure.negative ? `-${valueless.value}` : valueless.value };
	}
	if (structure.utility.startsWith("items-")) {
		const word = lookupOf(ALIGN_WORDS, structure.rest) ?? structure.rest;
		return { prop: "align-items", value: word };
	}
	if (structure.utility.startsWith("justify-")) {
		const word = lookupOf(ALIGN_WORDS, structure.rest) ?? structure.rest;
		return { prop: "justify-content", value: word };
	}
	if (structure.utility === "flex") return { prop: "display", value: "flex" };
	if (structure.head === "flex" && ["1", "auto", "initial", "none"].includes(structure.rest)) {
		return { prop: "flex", value: structure.rest };
	}
	if (structure.head === "shrink") return { prop: "flex-shrink", value: structure.rest };
	if (structure.head === "grow") return { prop: "flex-grow", value: structure.rest };
	if (structure.head === "basis") {
		const value = spacingValue(structure);
		return value === null ? null : { prop: "flex-basis", value };
	}
	if (structure.head === "z") {
		const value = structure.arbitrary ?? structure.rest;
		return value === "" ? null : { prop: "z-index", value: structure.negative ? `-${value}` : value };
	}
	if (structure.head === "opacity") return { prop: "opacity", value: opacityValue(structure) };
	if (structure.head === "text") return textReading(structure);
	if (structure.head === "font") return fontReading(structure);
	if (structure.head === "border") return borderReading(structure);
	if (structure.head === "rounded" || structure.head === "rounded") {
		if (structure.arbitrary !== null) return { prop: "border-radius", value: structure.arbitrary };
		const size = lookupOf(RADIUS_SIZES, structure.rest);
		return size === undefined ? null : { prop: "border-radius", value: size };
	}
	if (structure.head === "shadow") {
		if (structure.rest === "" && structure.arbitrary === null) {
			return { prop: "box-shadow", value: "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)" };
		}
		const shadow = structure.arbitrary ?? lookupOf(SHADOWS, structure.rest);
		return shadow === undefined ? null : { prop: "box-shadow", value: shadow };
	}
	if (structure.head === "bg") {
		const value = structure.arbitrary ?? structure.rest;
		if (value.startsWith("url(") || value.includes("gradient(")) return { prop: "background-image", value };
		return { prop: "background-color", value };
	}
	if (structure.head === "cursor") {
		const value = structure.arbitrary ?? structure.rest;
		return value === "" ? null : { prop: "cursor", value };
	}
	if (structure.head === "duration" || structure.head === "delay") {
		const raw = structure.arbitrary ?? structure.rest;
		const value = isUnsignedDecimal(raw) ? `${raw}ms` : raw;
		return { prop: HEAD_PROPERTY[structure.head] ?? structure.head, value };
	}
	const prop = lookupOf(HEAD_PROPERTY, structure.head);
	if (prop !== undefined) {
		if (prop === "transition-duration" || prop === "transition-delay") {
			const raw = structure.arbitrary ?? structure.rest;
			return { prop, value: isUnsignedDecimal(raw) ? `${raw}ms` : raw };
		}
		const allowKeywords = !["opacity", "z-index", "order", "gap"].includes(prop);
		const value = spacingValue(structure, allowKeywords);
		return value === null ? null : { prop, value };
	}
	if (structure.utility === "transition") return { prop: "transition-property", value: "all" };
	if (structure.utility.startsWith("transition-")) return { prop: "transition-property", value: structure.rest };
	if (structure.head === "translate") {
		const raw = structure.arbitrary ?? structure.rest;
		if (structure.utility.startsWith("translate-x")) return { prop: "translate", value: `${structure.negative ? "-" : ""}${raw} 0` };
		if (structure.utility.startsWith("translate-y")) return { prop: "translate", value: `0 ${structure.negative ? "-" : ""}${raw}` };
	}
	if (structure.head === "scale" || structure.head === "rotate") {
		const raw = structure.arbitrary ?? structure.rest;
		const value = isSignedDecimal(raw) && structure.head === "scale" ? formatNumber(Number(raw) / 100) : raw;
		return { prop: structure.head, value };
	}
	if (structure.head === "max" || structure.head === "min") return null;
	return null;
};

/**
 * The property and value a token writes; `null` when the reading knows nothing about
 * it (the token then stays a token).
 */
const readingOf = (structure: TokenStructure): { prop: string; value: string } | null => {
	if (structure.arbitrary !== null && structure.head === "text") {
		return textReading(structure);
	}
	if (structure.utility === "flex") return { prop: "display", value: "flex" };
	return genericReading(structure);
};

const varReferencesOf = (text: string): readonly string[] => {
	const targets: string[] = [];
	const pattern = /var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text)) !== null) {
		const target = match[1];
		if (target !== undefined) targets.push(target);
	}
	return targets;
};

/** The declarations a set of Tailwind class tokens writes (§2.6, the Tailwind row). */
export function tailwindToCssDecls(
	tokens: readonly string[],
	from = "",
	startLine = 0,
): PieceResult<CanonicalCssDecl[]> {
	const decls: CanonicalCssDecl[] = [];
	const relations: Relation[] = [];
	for (const token of tokens) {
		const reading = readingOf(structureOf(token));
		if (reading === null) continue;
				decls.push(canonicalizeDeclaration(reading.prop, reading.value, "tailwind", "", token, { line: startLine }));
		relations.push({ from, kind: "assign", subkind: null, target: reading.prop, line: startLine });
		for (const target of varReferencesOf(reading.value)) {
			relations.push({ from, kind: "read", subkind: null, target, line: startLine });
		}
	}
	return { canonical: decls, relations };
}

/** The structural view of a canonical markup node needed to read its `className` tokens. */
export interface MarkupTreeLike {
	readonly roots: readonly MarkupNodeLike[];
}

export interface MarkupNodeLike {
	readonly attributes: readonly { readonly name: string; readonly value: string | null }[];
	readonly children: readonly MarkupNodeLike[];
	/** Expansion chain; a non-empty chain marks a node produced by expanding a component. */
	readonly via?: readonly string[];
}

const tokensOfClassValue = (value: string | null): readonly string[] => {
	if (value === null) return [];
	const text = value.replace(/^['"]|['"]$/g, "").replace(/[{}]/g, "");
	return text.split(/\s+/).filter((token) => token.length > 0);
};

/** The Tailwind class tokens carried by the `className` attributes of one markup tree. */
export function tailwindTokensOfTree(
	tree: MarkupTreeLike,
	options: { readonly authoredOnly?: boolean } = {},
): readonly string[] {
	const tokens: string[] = [];
	const visit = (node: MarkupNodeLike): void => {
		const expanded = (node.via?.length ?? 0) > 0;
		if (!options.authoredOnly || !expanded) {
			for (const attribute of node.attributes) {
				if (attribute.name === "className") tokens.push(...tokensOfClassValue(attribute.value));
			}
		}
		for (const child of node.children) visit(child);
	};
	for (const root of tree.roots) visit(root);
	return tokens;
}
