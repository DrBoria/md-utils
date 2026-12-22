// packages/utils/normalize/markup/angular-html.ts (stateless, 0 dependencies on ESLint/DB)
//
// An Angular template read as a canonical HTML tree (§2.6, the markup row — Angular
// carries the same relations as React and Vue, another syntax): the tags the template
// writes, the attributes each holds, the nesting between them. Text children are
// discarded: the tree is tags, attributes and nesting (§2.6, Example 4).
//
// The Angular attribute spellings map onto the same relations (§2.6): a static
// attribute `name="value"` is `assign`; a property binding `[name]="expr"` and an
// event `(name)="handler"` are `read` of what they bind or listen to. Like the Vue
// codec, no TypeScript parser is built — a template is read as text.

import type { CanonicalHtmlAttr, CanonicalHtmlNode, CanonicalHtmlTree } from "./react-html";
import { spanOfText } from "../span";
import type { NormalizeResult, OriginSpan, Relation } from "../types";

// --- the scanner ------------------------------------------------------------------------------------

/** One element of a template: tag name, attribute units, children, line. */
interface ScanElement {
	readonly tag: string;
	readonly attrs: readonly ScanAttr[];
	/** Mutable while the scan runs, frozen in the returned node. */
	children: ScanElement[];
	readonly line: number;
	/** The span of the written element — its whole opening tag, 0-based (§2.5, §5.0). */
	readonly origin: OriginSpan;
}

interface ScanAttr {
	readonly name: string;
	readonly kind: "static" | "binding" | "event";
	readonly value: string;
}

/**
 * The template's elements, read from the opening tags in source order: `<app-root>`
 * opens, `</app-root>` closes, `<input … />` is a leaf. The nesting follows the close
 * tags; a tag is its written name.
 */
const scanElements = (text: string): readonly ScanElement[] => {
	const roots: ScanElement[] = [];
	const stack: ScanElement[] = [];
	const push = (element: ScanElement): void => {
		if (stack.length === 0) roots.push(element);
		else stack[stack.length - 1]?.children.push(element);
	};
	const pattern = /<(\/?)([A-Za-z][\w.-]*)([^>]*?)(\/?)>/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text)) !== null) {
		const closing = match[1] === "/";
		const tag = match[2];
		const attrText = match[3];
		const selfClosing = match[4] === "/";
		const line = text.slice(0, match.index).split("\n").length - 1;
		if (tag === undefined) continue;
		if (closing) {
			stack.pop();
			continue;
		}
		const element: ScanElement = {
			tag,
			attrs: scanAttrs(attrText),
			children: [],
			line,
			origin: spanOfText(text, match.index, match.index + match[0].length),
		};
		push(element);
		if (!selfClosing) stack.push(element);
	}
	return roots;
};

/** The attributes of one opening tag, in source order: `[name]="expr"`, `(name)="handler"`, `name="value"`. */
const scanAttrs = (attrText: string): readonly ScanAttr[] => {
	const attrs: ScanAttr[] = [];
	// `(event)`, `[property]`, then a quoted value. `[(twoWay)]` collapses to the
	// binding name between the brackets.
	const pattern = /(\(([^)]+)\)|\[([^\]]+)\])\s*=\s*(?:"([^"]*)"|'([^']*)')|([A-Za-z_][\w.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(attrText)) !== null) {
		const event = match[2];
		const binding = match[3];
		const plain = match[6];
		const value = match[4] ?? match[5] ?? match[7] ?? match[8] ?? "";
		if (event !== undefined) attrs.push({ name: event, kind: "event", value });
		else if (binding !== undefined) attrs.push({ name: binding.replace(/[()]/g, ""), kind: "binding", value });
		else if (plain !== undefined) attrs.push({ name: plain, kind: "static", value });
	}
	return attrs;
};

// --- the normalizer -----------------------------------------------------------------------------------

/** The relations one scanned element carries (§2.6): `call` (framework) per tag, `read` per binding/event, `assign` per static attribute. */
const elementRelationsOf = (element: ScanElement): readonly Relation[] => {
	const relations: Relation[] = [{ from: element.tag, kind: "call", subkind: "framework", target: element.tag, line: element.line }];
	for (const attr of element.attrs) {
		if (attr.kind === "static") {
			relations.push({ from: element.tag, kind: "assign", subkind: null, target: attr.name, line: element.line });
		} else {
			relations.push({ from: element.tag, kind: "read", subkind: null, target: attr.value, line: element.line });
		}
	}
	return relations;
};

/** The tree node(s) of the scanned elements, children recursively. */
const nodeOf = (element: ScanElement): CanonicalHtmlNode => ({
	tag: element.tag,
	writtenTag: element.tag,
	attributes: element.attrs.map((attr): CanonicalHtmlAttr => ({ name: attr.name, value: attr.value, read: attr.kind === "static" ? null : attr.value })),
	children: element.children.map(nodeOf),
	line: element.line,
	origin: element.origin,
});

/**
 * The direct transformation: an Angular template's text -> the canonical HTML tree
 * (§2.6). Text is discarded; when the text holds no tag, `canonical` is `null` and
 * the reason is in `diagnostics`. The relations come from the SAME call.
 */
export function angularHtmlToCanonicalTree(
	sourceText: string,
	fileName?: string,
): NormalizeResult<CanonicalHtmlTree | null> & { readonly relations: readonly Relation[] } {
	const elements = scanElements(sourceText);
	if (elements.length === 0) {
		return { canonical: null, relations: [], diagnostics: ["no tag found in the given text"], meta: { fileName: fileName ?? null } };
	}
	const relations: Relation[] = [];
	const collect = (element: ScanElement): void => {
		relations.push(...elementRelationsOf(element));
		element.children.forEach(collect);
	};
	elements.forEach(collect);
	return { canonical: { roots: elements.map(nodeOf) }, relations, diagnostics: [], meta: { fileName: fileName ?? null } };
}
