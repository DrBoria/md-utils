// packages/utils/normalize/markup/react-html.ts (stateless, 0 dependencies on ESLint/DB)
//
// JSX markup read as a canonical DOM tree (§2.6, the markup row): the tags a
// component writes, the attributes each holds, the nesting between them. The
// resolver is a pure function of the text it is given:
//
//   • a native tag stays as written (`b` → `strong`, `i` → `em`);
//   • a styled block declared in the same text resolves to its base tag and its
//     CSS declarations are attached to every node written with that styled name;
//   • Tailwind utility tokens of a `className` become canonical CSS declarations
//     on that node;
//   • a component body the resolver is given (`opts.resolveComponent`, or a
//     local component of the same text) is expanded into the HTML it renders.
//     Every expanded node carries the root usage line, the name the reader
//     wrote (`codeName`) and the `via` chain (written name first, producer
//     last). A component that has no body, or expanded past the caller's
//     budget, stays a reference node (`reference: true`).
//
// The root usage itself stays a reference wrapper (`reference: true`,
// `component` = the name written) around its expanded body: the DOM of a
// shared component can be dropped from the comparison while the reference
// stays for the framework category (§5.1).
//
// The attributes carry what the source wrote: `name` as written; `value` is the
// literal or the JSX expression text; `read` is the identifier an expression
// attribute reads (`onClick={toggle}` → `read: "toggle"`, §2.6). The relations
// of the tree come from the SAME call (§2.6, the markup row): `call` with
// subkind `framework` for every authored tag, `read` for an expression
// attribute, `assign` for a value attribute.

import type * as TypeScript from "typescript";

import type { Lookup } from "./../../collection/lookup";
import { createLookup, lookupOf, setLookup } from "./../../collection/lookup";
import type { CanonicalCssDecl } from "./../css/canonical-css";
import { styledTemplateToCssDecls } from "./../css/styled-css";
import { tailwindToCssDecls } from "./../css/tailwind-css";
import { spanOfNode, spanShiftLines } from "./../span";
import type { NormalizeResult, OriginSpan, Relation } from "./../types";
import { loadRuntimeModule } from "./../runtime";

type Parser = typeof TypeScript;

let parser: Parser | null = null;
const loadParser = (): Parser => {
	if (parser === null) parser = loadRuntimeModule<Parser>("typescript");
	return parser;
};

// --- the canonical HTML shape -------------------------------------------------------------------

/** One attribute of one node, as the source wrote it. */
export interface CanonicalHtmlAttr {
	readonly name: string;
	/**
	 * The attribute's value as written: a string literal carries its quotes
	 * (`tone="muted"` → `"\"muted\""`), a JSX expression carries its braces
	 * (`count={2}` → `"{2}"`, `aria-pressed={active}` → `"{active}"`).
	 */
	readonly value: string | null;
	/** The identifier an expression attribute reads (`onClick={toggle}` → `toggle`); `null` when it reads none. */
	readonly read: string | null;
}

/** One node of the tree: a tag, its attributes, its child nodes. No text nodes. */
export interface CanonicalHtmlNode {
	readonly tag: string;
	/** The tag as written in the text that produced this node (before styled-alias collapse and native equivalence). */
	readonly writtenTag?: string;
	readonly attributes: readonly CanonicalHtmlAttr[];
	readonly children: readonly CanonicalHtmlNode[];
	/** The 1-based source line of the usage this node anchors on. */
	readonly line: number;
	/** The span of the written element — its whole opening tag, attributes
	 *  included (for an expanded node — the usage element that pulled the body
	 *  in), 0-based, the end exclusive (§2.5, §5.0). */
	readonly origin: OriginSpan;
	/** The component the reader wrote in the root text when this node came from expanding it. */
	readonly codeName?: string | null;
	/** Expansion chain: the name written first, the producers after it. */
	readonly via?: readonly string[];
	/** The component usage this node stands for (a reference wrapper, expanded or not). */
	readonly component?: string | null;
	/** True when the node is a reference to a component, never a native HTML element. */
	readonly reference?: boolean;
	/** Resolved CSS declarations attached to this node (styled block and Tailwind className). */
	readonly decls?: readonly CanonicalCssDecl[];
	/** Text content directly inside this element, whitespace-normalised. */
	readonly text?: string;
}

/** The canonical HTML tree of a component: its root node(s). */
export interface CanonicalHtmlTree {
	readonly roots: readonly CanonicalHtmlNode[];
}

/** One imported component body the runner resolves for the resolver. */
export interface ComponentSource {
	readonly sourceText: string;
	readonly fileName: string;
	/** The declared/exported component name to expand (`default` for a default export). */
	readonly tag: string;
}

/** The budgets the caller owns; an omitted field means unbounded. */
export interface ReactHtmlLimits {
	readonly unfoldDepth?: number;
	readonly treeNodes?: number;
	readonly literalDepth?: number;
	readonly literalCount?: number;
}

/** Options of the React resolver. */
export interface ReactHtmlOptions {
	/** `Section` → `section`: the tag a styled wrapper the caller names collapses to. */
	readonly tagAliases?: Readonly<Record<string, string>>;
	/** The acting piece's local key for the relations; defaults to the tag. */
	readonly from?: string;
	/** Added to every node's line when the source text is a slice of a larger file. */
	readonly lineOffset?: number;
	/** Added to the columns of nodes on the FIRST line of `sourceText` when the
	 *  slice starts mid-line (its first character is not at column 0). */
	readonly columnOffset?: number;
	/** The whole file when `sourceText` is only a JSX slice: styled blocks and local components are read from it. */
	readonly fileSourceText?: string;
	/** Resolver of an imported component body; `fromFileName` names the file the tag was written in. */
	readonly resolveComponent?: (tag: string, fromFileName: string | undefined) => ComponentSource | null;
	/** Unfold/node/literal budgets; omitted means unbounded. */
	readonly limits?: ReactHtmlLimits;
}

// --- internal shapes -----------------------------------------------------------------------------

interface StyledInfo {
	readonly tag: string | null;
	readonly decls: readonly CanonicalCssDecl[];
}

interface SourceIndex {
        readonly sourceFile: TypeScript.SourceFile;
        readonly fileName: string | undefined;
        readonly localComponents: ReadonlyMap<string, JsxRoot>;
        readonly styled: Lookup<StyledInfo>;
}

interface BuildSource {
	readonly index: SourceIndex;
	readonly sourceFile: TypeScript.SourceFile;
	readonly lineOffset: number;
	readonly columnOffset: number;
	readonly rootText: boolean;
}

interface Anchor {
	readonly origin: OriginSpan;
	readonly codeName: string;
	readonly via: readonly string[];
}

interface Slot {
	readonly children: readonly DraftNode[];
	used: boolean;
}

interface DraftNode {
	tag: string;
	writtenTag: string;
	attributes: CanonicalHtmlAttr[];
	children: DraftNode[];
	origin: OriginSpan;
	codeName?: string | null;
	via?: readonly string[];
	component?: string | null;
	reference?: boolean;
	text?: string;
	styledDecls: CanonicalCssDecl[];
	classTokens: string[];
}

interface BuildState {
	readonly ts: Parser;
	readonly opts: ReactHtmlOptions;
	readonly aliases: Lookup<string>;
	readonly relations: Relation[];
	nodeCount: number;
	readonly active: Set<string>;
	readonly indexCache: Map<string, SourceIndex>;
}

type JsxRoot = TypeScript.JsxElement | TypeScript.JsxSelfClosingElement | TypeScript.JsxFragment;

// --- generic helpers ------------------------------------------------------------------------------

const unwrap = (ts: Parser, node: TypeScript.Expression): TypeScript.Expression => {
	let current = node;
	while (
		ts.isParenthesizedExpression(current) ||
		ts.isAsExpression(current) ||
		ts.isTypeAssertionExpression(current) ||
		ts.isSatisfiesExpression(current) ||
		ts.isNonNullExpression(current)
	) {
		current = current.expression;
	}
	return current;
};

const NATIVE_TAG_CANONICAL: Readonly<Record<string, string>> = { b: "strong", i: "em" };
const nativeTag = (tag: string): string => lookupOf(NATIVE_TAG_CANONICAL, tag) ?? tag;

const isNativeTag = (tag: string): boolean => {
	const first = tag.charAt(0);
	return first.length > 0 && first === first.toLowerCase() && first !== first.toUpperCase();
};

const isUpperStart = (tag: string): boolean => {
	const first = tag.charAt(0);
	return first.length > 0 && first === first.toUpperCase() && first !== first.toLowerCase();
};

// --- JSX extraction helpers -----------------------------------------------------------------------

const isJsxRoot = (ts: Parser, node: TypeScript.Node): node is JsxRoot =>
	ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node);

const jsxNodesIn = (ts: Parser, node: TypeScript.Node | undefined): JsxRoot[] => {
	if (node === undefined) return [];
	if (isJsxRoot(ts, node)) return [node];
	if (ts.isJsxExpression(node)) return jsxNodesIn(ts, node.expression);
	if (
		ts.isParenthesizedExpression(node) ||
		ts.isAsExpression(node) ||
		ts.isTypeAssertionExpression(node) ||
		ts.isSatisfiesExpression(node) ||
		ts.isNonNullExpression(node)
	) {
		return jsxNodesIn(ts, node.expression);
	}
	if (ts.isConditionalExpression(node)) return [...jsxNodesIn(ts, node.whenTrue), ...jsxNodesIn(ts, node.whenFalse)];
	if (ts.isBinaryExpression(node)) {
		const operator = node.operatorToken.kind;
		if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return jsxNodesIn(ts, node.right);
		if (operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.QuestionQuestionToken) {
			return [...jsxNodesIn(ts, node.left), ...jsxNodesIn(ts, node.right)];
		}
		return [];
	}
	if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((element) => jsxNodesIn(ts, element));
	if (ts.isCallExpression(node)) return node.arguments.flatMap((argument) => jsxNodesIn(ts, argument));
	if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)) {
		return jsxNodesIn(ts, node.body);
	}
	if (ts.isBlock(node)) {
		return node.statements
			.filter((statement) => ts.isReturnStatement(statement))
			.flatMap((statement) => jsxNodesIn(ts, (statement as TypeScript.ReturnStatement).expression));
	}
	return [];
};

const componentJsxOfExpression = (ts: Parser, expression: TypeScript.Expression | undefined): JsxRoot | null => {
	if (expression === undefined) return null;
	const expr = unwrap(ts, expression);
	if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) return jsxNodesIn(ts, expr.body)[0] ?? null;
	if (ts.isCallExpression(expr)) {
		for (const argument of expr.arguments) {
			const found = componentJsxOfExpression(ts, argument);
			if (found !== null) return found;
		}
		return null;
	}
	if (ts.isObjectLiteralExpression(expr)) {
		for (const property of expr.properties) {
			if (ts.isPropertyAssignment(property) && property.name !== undefined && property.name.getText() === "body") {
				return componentJsxOfExpression(ts, property.initializer);
			}
		}
		return null;
	}
	if (ts.isConditionalExpression(expr)) {
		return jsxNodesIn(ts, expr.whenTrue)[0] ?? jsxNodesIn(ts, expr.whenFalse)[0] ?? null;
	}
	return jsxNodesIn(ts, expr)[0] ?? null;
};

const functionBodyJsxOf = (ts: Parser, node: TypeScript.FunctionDeclaration): JsxRoot | null => {
	if (node.body === undefined) return null;
	return jsxNodesIn(ts, node.body)[0] ?? null;
};

/** The JSX root of a declaration named `name` in one parsed source file. */
const findComponentJsx = (ts: Parser, sourceFile: TypeScript.SourceFile, name: string): JsxRoot | null => {
	let found: JsxRoot | null = null;
	const visit = (node: TypeScript.Node): void => {
		if (found !== null) return;
		if (name === "default" && ts.isExportAssignment(node)) {
			const expression = unwrap(ts, node.expression);
			if (ts.isIdentifier(expression)) {
				const resolved = findNamedComponentJsx(ts, sourceFile, expression.text);
				if (resolved !== null) found = resolved;
				return;
			}
			const body = componentJsxOfExpression(ts, expression);
			if (body !== null) found = body;
			return;
		}
		if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
			const body = functionBodyJsxOf(ts, node);
			if (body !== null) found = body;
			return;
		}
		if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
			const body = componentJsxOfExpression(ts, node.initializer);
			if (body !== null) found = body;
			return;
		}
		node.forEachChild(visit);
	};
	if (name === "default") {
		for (const statement of sourceFile.statements) {
			if (ts.isExportAssignment(statement)) visit(statement);
			else if (ts.isFunctionDeclaration(statement) && (statement.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) {
				const body = functionBodyJsxOf(ts, statement);
				if (body !== null) return body;
			} else if (ts.isExportDeclaration(statement) && statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause)) {
				for (const element of statement.exportClause.elements) {
					if (element.name.text === "default") {
						const local = element.propertyName?.text ?? element.name.text;
						const body = findNamedComponentJsx(ts, sourceFile, local);
						if (body !== null) return body;
					}
				}
			}
			if (found !== null) break;
		}
		return found;
	}
	sourceFile.forEachChild(visit);
	return found;
};

const findNamedComponentJsx = (ts: Parser, sourceFile: TypeScript.SourceFile, name: string): JsxRoot | null => {
	let found: JsxRoot | null = null;
	const visit = (node: TypeScript.Node): void => {
		if (found !== null) return;
		if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
			const body = componentJsxOfExpression(ts, node.initializer);
			if (body !== null) found = body;
			return;
		}
		if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
			const body = functionBodyJsxOf(ts, node);
			if (body !== null) found = body;
			return;
		}
		node.forEachChild(visit);
	};
	sourceFile.forEachChild(visit);
	return found;
};

// --- source index: styled blocks and local components ----------------------------------------------

/** The span of a parser node in its file, shifted when the text is a slice. */
const originOfNode = (
	sourceFile: TypeScript.SourceFile,
	node: TypeScript.Node,
	lineOffset = 0,
	columnOffset = 0,
): OriginSpan => {
	const span = spanOfNode(sourceFile, node);
	const shifted = spanShiftLines(span, lineOffset);
	if (columnOffset === 0) return shifted;
	const sameFirst = span.line === 0;
	const endFirst = (span.lineEnd ?? span.line) === 0;
	return {
		...shifted,
		...(sameFirst && shifted.column !== undefined ? { column: shifted.column + columnOffset } : {}),
		...(endFirst && shifted.columnEnd !== undefined ? { columnEnd: shifted.columnEnd + columnOffset } : {}),
	};
};

/** The place the content of a template literal begins (just after the backtick). */
const templateBaseOf = (sourceFile: TypeScript.SourceFile, template: TypeScript.Node): { readonly line: number; readonly column: number } => {
	const at = sourceFile.getLineAndCharacterOfPosition(template.getStart(sourceFile) + 1);
	return { line: at.line, column: at.character };
};

const collectStyled = (ts: Parser, sourceFile: TypeScript.SourceFile): Lookup<StyledInfo> => {
	const styled = createLookup<StyledInfo>();
	const visit = (node: TypeScript.Node): void => {
		if (
			ts.isVariableDeclaration(node) &&
			ts.isIdentifier(node.name) &&
			node.initializer !== undefined &&
			ts.isTaggedTemplateExpression(node.initializer)
		) {
			const tag = node.initializer.tag;
			let baseTag: string | null = null;
			let componentRef: string | null = null;
			if (
				ts.isPropertyAccessExpression(tag) &&
				ts.isIdentifier(tag.expression) &&
				tag.expression.text === "styled" &&
				ts.isIdentifier(tag.name)
			) {
				baseTag = tag.name.text.toLowerCase();
			} else if (
				ts.isCallExpression(tag) &&
				ts.isIdentifier(tag.expression) &&
				tag.expression.text === "styled" &&
				tag.arguments.length === 1
			) {
				const argument = tag.arguments[0];
				if (argument !== undefined && ts.isIdentifier(argument)) componentRef = argument.text;
			}
			if (baseTag === null && componentRef === null) {
				node.forEachChild(visit);
				return;
			}
			const rawTemplate = node.initializer.template.getText(sourceFile);
			const templateText =
				rawTemplate.startsWith("`") && rawTemplate.endsWith("`") ? rawTemplate.slice(1, -1) : rawTemplate;
			const base = templateBaseOf(sourceFile, node.initializer.template);
			const elementPath = baseTag ?? componentRef ?? "";
			const decls = styledTemplateToCssDecls(templateText, elementPath, "", base).canonical;
			if (baseTag !== null) {
				setLookup(styled, node.name.text, { tag: baseTag, decls });
			} else if (componentRef !== null) {
				setLookup(styled, node.name.text, { tag: null, decls });
			}
			return;
		}
		node.forEachChild(visit);
	};
	sourceFile.forEachChild(visit);
        return styled;
};

const collectLocalComponents = (ts: Parser, sourceFile: TypeScript.SourceFile): ReadonlyMap<string, JsxRoot> => {
	const components = new Map<string, JsxRoot>();
	const visit = (node: TypeScript.Node): void => {
		if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isUpperStart(node.name.text)) {
			const body = componentJsxOfExpression(ts, node.initializer);
			if (body !== null) {
				components.set(node.name.text, body);
				return;
			}
		}
		if (ts.isFunctionDeclaration(node) && node.name !== undefined && isUpperStart(node.name.text)) {
			const body = functionBodyJsxOf(ts, node);
			if (body !== null) {
				components.set(node.name.text, body);
				return;
			}
		}
		node.forEachChild(visit);
	};
	sourceFile.forEachChild(visit);
	return components;
};

const scriptKindOf = (ts: Parser, fileName: string | undefined): TypeScript.ScriptKind =>
	fileName !== undefined && (fileName.endsWith(".tsx") || fileName.endsWith(".jsx"))
		? ts.ScriptKind.TSX
		: fileName !== undefined && (fileName.endsWith(".ts") || fileName.endsWith(".js"))
			? ts.ScriptKind.TS
			: ts.ScriptKind.TSX;

const indexOfSource = (ts: Parser, sourceText: string, fileName: string | undefined): SourceIndex => {
	const sourceFile = ts.createSourceFile(fileName ?? "markup.tsx", sourceText, ts.ScriptTarget.Latest, true, scriptKindOf(ts, fileName));
	const styled = collectStyled(ts, sourceFile);
	const localComponents = collectLocalComponents(ts, sourceFile);
	return { sourceFile, fileName, localComponents, styled };
};

// --- attribute reading ---------------------------------------------------------------------------

interface AttributeRead {
	readonly attributes: readonly CanonicalHtmlAttr[];
	readonly classTokens: readonly string[];
}

const collectStringLiterals = (
	ts: Parser,
	node: TypeScript.Node | undefined,
	limits: ReactHtmlLimits | undefined,
	out: string[],
	depth = 0,
): void => {
	if (node === undefined) return;
	if (limits?.literalDepth !== undefined && depth > limits.literalDepth) return;
	if (limits?.literalCount !== undefined && out.length >= limits.literalCount) return;
	if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
		out.push(node.text);
		return;
	}
	if (ts.isNumericLiteral(node)) {
		out.push(node.text);
		return;
	}
	if (
		ts.isParenthesizedExpression(node) ||
		ts.isAsExpression(node) ||
		ts.isTypeAssertionExpression(node) ||
		ts.isSatisfiesExpression(node) ||
		ts.isNonNullExpression(node)
	) {
		collectStringLiterals(ts, node.expression, limits, out, depth + 1);
		return;
	}
	if (ts.isTemplateExpression(node)) {
		if (node.head.text) out.push(node.head.text);
		for (const span of node.templateSpans) {
			if (span.literal.text) out.push(span.literal.text);
			collectStringLiterals(ts, span.expression, limits, out, depth + 1);
		}
		return;
	}
	if (ts.isConditionalExpression(node)) {
		collectStringLiterals(ts, node.whenTrue, limits, out, depth + 1);
		collectStringLiterals(ts, node.whenFalse, limits, out, depth + 1);
		return;
	}
	if (ts.isBinaryExpression(node)) {
		collectStringLiterals(ts, node.left, limits, out, depth + 1);
		collectStringLiterals(ts, node.right, limits, out, depth + 1);
		return;
	}
	if (ts.isCallExpression(node)) {
		for (const argument of node.arguments) collectStringLiterals(ts, argument, limits, out, depth + 1);
		return;
	}
	if (ts.isJsxExpression(node)) {
		collectStringLiterals(ts, node.expression, limits, out, depth + 1);
		return;
	}
	if (ts.isArrayLiteralExpression(node)) {
		for (const element of node.elements) collectStringLiterals(ts, element, limits, out, depth + 1);
		return;
	}
};

const tokensOfText = (text: string, out: string[]): void => {
	for (const token of text.split(/\s+/)) if (token.length > 0 && !out.includes(token)) out.push(token);
};

const readAttributes = (
	ts: Parser,
	sourceFile: TypeScript.SourceFile,
	opening: TypeScript.JsxOpeningElement | TypeScript.JsxSelfClosingElement,
	limits: ReactHtmlLimits | undefined,
): AttributeRead => {
	const attributes: CanonicalHtmlAttr[] = [];
	const classTokens: string[] = [];
	for (const attribute of opening.attributes.properties) {
		if (!ts.isJsxAttribute(attribute)) continue; // a JSX spread is not an attribute (§2.6: tags, attributes, nesting)
		const name = ts.isIdentifier(attribute.name) ? attribute.name.text : attribute.name.getText(sourceFile);
		if (attribute.initializer === undefined) {
			attributes.push({ name, value: null, read: null });
			continue;
		}
		if (ts.isStringLiteral(attribute.initializer)) {
			attributes.push({ name, value: `"${attribute.initializer.text}"`, read: null });
			if (name === "className" || name === "class") tokensOfText(attribute.initializer.text, classTokens);
			continue;
		}
		if (ts.isJsxExpression(attribute.initializer)) {
			const expression = attribute.initializer.expression;
			const text = expression === undefined ? null : expression.getText(sourceFile);
			const read = expression !== undefined && ts.isIdentifier(expression) ? expression.text : null;
			attributes.push({ name, value: text === null ? null : `{${text}}`, read });
			if ((name === "className" || name === "class") && expression !== undefined) {
				const parts: string[] = [];
				collectStringLiterals(ts, expression, limits, parts);
				for (const part of parts) tokensOfText(part, classTokens);
			}
			continue;
		}
		attributes.push({ name, value: attribute.initializer.getText(sourceFile), read: null });
	}
	return { attributes, classTokens };
};

const attributeRelationsOf = (
	from: string,
	attributes: readonly CanonicalHtmlAttr[],
	line: number,
): readonly Relation[] => {
	const relations: Relation[] = [];
	for (const attribute of attributes) {
		if (attribute.read !== null) {
			relations.push({ from, kind: "read", subkind: null, target: attribute.read, line });
		} else if (attribute.value !== null) {
			relations.push({ from, kind: "assign", subkind: null, target: attribute.name, line });
		}
	}
	return relations;
};

const directTextOf = (ts: Parser, element: TypeScript.JsxElement): string | undefined => {
	const parts: string[] = [];
	for (const child of element.children) {
		if (ts.isJsxText(child)) {
			const text = child.text.replace(/\s+/g, " ").trim();
			if (text.length > 0) parts.push(text);
			continue;
		}
		if (ts.isJsxExpression(child) && child.expression !== undefined) {
			const expression = unwrap(ts, child.expression);
			if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
				const text = expression.text.replace(/\s+/g, " ").trim();
				if (text.length > 0) parts.push(text);
			}
		}
	}
	return parts.length === 0 ? undefined : parts.join(" ");
};

const isChildrenSlot = (ts: Parser, expression: TypeScript.Expression | undefined): boolean => {
	if (expression === undefined) return false;
	const expr = unwrap(ts, expression);
	if (ts.isIdentifier(expr)) return expr.text === "children";
	if (ts.isPropertyAccessExpression(expr)) return expr.name.text === "children";
	return false;
};

// --- the tree builder -----------------------------------------------------------------------------

const appendVia = (via: readonly string[], name: string): readonly string[] =>
	via.length > 0 && via[via.length - 1] === name ? via : [...via, name];

const mergeAttributes = (
	ts: Parser,
	sourceFile: TypeScript.SourceFile,
	resolved: readonly CanonicalHtmlAttr[],
	usage: readonly CanonicalHtmlAttr[],
	combinedClassTokens: readonly string[],
): readonly CanonicalHtmlAttr[] => {
	const merged: CanonicalHtmlAttr[] = resolved.map((attribute) => ({ ...attribute }));
	for (const attribute of usage) {
		const index = merged.findIndex((entry) => entry.name === attribute.name);
		if (index === -1) {
			merged.push({ ...attribute });
			continue;
		}
		if ((attribute.name === "className" || attribute.name === "class") && combinedClassTokens.length > 0) {
			merged[index] = { name: attribute.name, value: `"${combinedClassTokens.join(" ")}"`, read: null };
		} else {
			merged[index] = { ...attribute };
		}
	}
	if (combinedClassTokens.length > 0 && !merged.some((entry) => entry.name === "className" || entry.name === "class")) {
		merged.push({ name: "className", value: `"${combinedClassTokens.join(" ")}"`, read: null });
	}
	void ts;
	void sourceFile;
	return merged;
};

const uniqueTokens = (left: readonly string[], right: readonly string[]): string[] => {
	const out = [...left];
	for (const token of right) if (!out.includes(token)) out.push(token);
	return out;
};

const buildElement = (
	state: BuildState,
	element: TypeScript.JsxElement | TypeScript.JsxSelfClosingElement,
	source: BuildSource,
	anchor: Anchor | null,
	depth: number,
	slot: Slot | null,
): DraftNode[] => {
	const ts = state.ts;
	const limits = state.opts.limits;
	if (limits?.treeNodes !== undefined && state.nodeCount >= limits.treeNodes) return [];
	state.nodeCount += 1;
	const opening = ts.isJsxElement(element) ? element.openingElement : element;
	const writtenTag = opening.tagName.getText(source.sourceFile);
	const ownOrigin: OriginSpan =
		anchor !== null
			? anchor.origin
			: originOfNode(source.sourceFile, opening, source.lineOffset, source.columnOffset);
	const { attributes, classTokens } = readAttributes(ts, source.sourceFile, opening, limits);
	const text = ts.isJsxElement(element) ? directTextOf(ts, element) : undefined;
	const codeName = anchor === null ? undefined : anchor.codeName;
	const via = anchor === null ? undefined : anchor.via;

	const children: DraftNode[] = [];
	if (ts.isJsxElement(element)) {
		for (const child of element.children) {
			if (isJsxRoot(ts, child)) {
				children.push(...buildJsxNode(state, child, source, anchor, depth, slot));
				continue;
			}
			if (!ts.isJsxExpression(child) || child.expression === undefined) continue;
			if (isChildrenSlot(ts, child.expression)) {
				if (slot !== null) {
					slot.used = true;
					for (const nested of slot.children) children.push(nested);
				}
				continue;
			}
			for (const inner of jsxNodesIn(ts, child.expression)) {
				children.push(...buildJsxNode(state, inner, source, anchor, depth, slot));
			}
		}
	}

	const styledInfo = lookupOf(source.index.styled, writtenTag);
	const alias = lookupOf(state.aliases, writtenTag);
	if (styledInfo !== undefined && styledInfo.tag !== null) {
		const tag = nativeTag(styledInfo.tag);
		if (source.rootText) emitRelations(state, source, writtenTag, attributes, ownOrigin);
		return [
			{
				tag,
				writtenTag,
				attributes: [...attributes],
				children,
				origin: ownOrigin,
				...(codeName === undefined ? {} : { codeName }),
				...(via === undefined ? {} : { via }),
				...(text === undefined ? {} : { text }),
				styledDecls: [...styledInfo.decls],
				classTokens: [...classTokens],
			},
		];
	}
	if (styledInfo !== undefined && styledInfo.tag === null) {
		// `styled(Component)` — the base component resolves like a component usage,
		// with the styled declarations attached onto the expanded root.
		const base = buildComponentUsage(state, writtenTag, attributes, classTokens, children, source, anchor, depth, ownOrigin, styledInfo.decls);
		if (source.rootText) emitRelations(state, source, writtenTag, attributes, ownOrigin);
		return base;
	}
	if (alias !== undefined) {
		if (source.rootText) emitRelations(state, source, writtenTag, attributes, ownOrigin);
		return [
			{
				tag: nativeTag(alias),
				writtenTag,
				attributes: [...attributes],
				children,
				origin: ownOrigin,
				...(codeName === undefined ? {} : { codeName }),
				...(via === undefined ? {} : { via }),
				...(text === undefined ? {} : { text }),
				styledDecls: [],
				classTokens: [...classTokens],
			},
		];
	}
	if (isNativeTag(writtenTag)) {
		if (source.rootText) emitRelations(state, source, writtenTag, attributes, ownOrigin);
		return [
			{
				tag: nativeTag(writtenTag),
				writtenTag,
				attributes: [...attributes],
				children,
				origin: ownOrigin,
				...(codeName === undefined ? {} : { codeName }),
				...(via === undefined ? {} : { via }),
				...(text === undefined ? {} : { text }),
				styledDecls: [],
				classTokens: [...classTokens],
			},
		];
	}
	if (source.rootText) emitRelations(state, source, writtenTag, attributes, ownOrigin);
	return buildComponentUsage(state, writtenTag, attributes, classTokens, children, source, anchor, depth, ownOrigin, []);
};

const emitRelations = (
	state: BuildState,
	source: BuildSource,
	writtenTag: string,
	attributes: readonly CanonicalHtmlAttr[],
	origin: OriginSpan,
): void => {
	const from = state.opts.from ?? writtenTag;
	const relationLine = Math.max(0, origin.line);
	state.relations.push({ from, kind: "call", subkind: "framework", target: writtenTag, line: relationLine });
	state.relations.push(...attributeRelationsOf(from, attributes, relationLine));
	void source;
};

const buildComponentUsage = (
	state: BuildState,
	writtenTag: string,
	attributes: readonly CanonicalHtmlAttr[],
	classTokens: readonly string[],
	children: readonly DraftNode[],
	source: BuildSource,
	anchor: Anchor | null,
	depth: number,
	ownOrigin: OriginSpan,
	extraStyledDecls: readonly CanonicalCssDecl[],
): DraftNode[] => {
	const ts = state.ts;
	const limits = state.opts.limits;
	const wrapper: DraftNode = {
		tag: writtenTag,
		writtenTag,
		component: writtenTag,
		reference: true,
		attributes: [...attributes],
		children: [],
		origin: ownOrigin,
		...(anchor === null ? {} : { codeName: anchor.codeName, via: anchor.via }),
		styledDecls: [],
		classTokens: [],
	};

	const maxDepth = limits?.unfoldDepth ?? Number.POSITIVE_INFINITY;
	if (depth >= maxDepth || writtenTag.includes(".")) {
		wrapper.children = [...children];
		return [wrapper];
	}

	const expansionAnchor = wrapAnchor(anchor, ownOrigin, writtenTag);
	let body: JsxRoot | null = null;
	let bodySource: BuildSource | null = null;
	let bodyKey: string | null = null;
	if (state.opts.resolveComponent !== undefined) {
		const resolved = state.opts.resolveComponent(writtenTag, source.index.fileName);
		if (resolved !== null) {
			let targetIndex = state.indexCache.get(resolved.fileName);
			if (targetIndex === undefined) {
				targetIndex = indexOfSource(ts, resolved.sourceText, resolved.fileName);
				state.indexCache.set(resolved.fileName, targetIndex);
			}
			const fromMap = targetIndex.localComponents.get(resolved.tag);
			const found = fromMap === undefined ? findComponentJsx(ts, targetIndex.sourceFile, resolved.tag) : fromMap;
			if (found !== null) {
				body = found;
				bodySource = { index: targetIndex, sourceFile: targetIndex.sourceFile, lineOffset: 0, columnOffset: 0, rootText: false };
				bodyKey = `${resolved.fileName}#${resolved.tag}`;
			}
		}
	}
	if (body === null) {
		const local = source.index.localComponents.get(writtenTag);
		if (local !== undefined) {
			const sameSource = source.index.sourceFile === source.sourceFile;
			body = local;
			bodySource = {
				index: source.index,
				sourceFile: source.index.sourceFile,
				lineOffset: sameSource ? source.lineOffset : 0,
				columnOffset: sameSource ? source.columnOffset : 0,
				rootText: false,
			};
			bodyKey = `${source.index.fileName ?? "markup.tsx"}#${writtenTag}`;
		}
	}
	if (body !== null && bodySource !== null && bodyKey !== null && !state.active.has(bodyKey)) {
		state.active.add(bodyKey);
		const expanded = buildBody(
			state,
			body,
			bodySource,
			expansionAnchor,
			attributes,
			classTokens,
			children,
			depth,
			extraStyledDecls,
		);
		state.active.delete(bodyKey);
		if (expanded.length > 0) {
			wrapper.children = expanded;
			return [wrapper];
		}
	}
	wrapper.children = [...children];
	return [wrapper];
};

const wrapAnchor = (anchor: Anchor | null, ownOrigin: OriginSpan, writtenTag: string): Anchor =>
	anchor === null
		? { origin: ownOrigin, codeName: writtenTag, via: [writtenTag] }
		: { origin: anchor.origin, codeName: anchor.codeName, via: appendVia(anchor.via, writtenTag) };

const buildBody = (
	state: BuildState,
	body: JsxRoot,
	bodySource: BuildSource,
	expansionAnchor: Anchor,
	usageAttributes: readonly CanonicalHtmlAttr[],
	usageClassTokens: readonly string[],
	usageChildren: readonly DraftNode[],
	depth: number,
	extraStyledDecls: readonly CanonicalCssDecl[],
): DraftNode[] => {
	const slot: Slot = { children: usageChildren, used: false };
	const roots = buildJsxNode(state, body, bodySource, expansionAnchor, depth + 1, slot);
	if (roots.length === 0) return [];
	if (!slot.used && usageChildren.length > 0) {
		roots[0]!.children.push(...usageChildren);
	}
	const combinedTokens = uniqueTokens(roots[0]?.classTokens ?? [], usageClassTokens);
	roots[0]!.attributes = [...mergeAttributes(state.ts, bodySource.sourceFile, roots[0]!.attributes, usageAttributes, combinedTokens)];
	roots[0]!.classTokens = combinedTokens;
	if (extraStyledDecls.length > 0) roots[0]!.styledDecls = [...extraStyledDecls, ...roots[0]!.styledDecls];
	return roots;
};

const buildJsxNode = (
	state: BuildState,
	node: JsxRoot,
	source: BuildSource,
	anchor: Anchor | null,
	depth: number,
	slot: Slot | null,
): DraftNode[] => {
	const ts = state.ts;
	if (ts.isJsxFragment(node)) {
		const out: DraftNode[] = [];
		for (const child of node.children) {
			if (isJsxRoot(ts, child)) {
				out.push(...buildJsxNode(state, child, source, anchor, depth, slot));
				continue;
			}
			if (!ts.isJsxExpression(child) || child.expression === undefined) continue;
			if (isChildrenSlot(ts, child.expression)) {
				if (slot !== null) {
					slot.used = true;
					for (const nested of slot.children) out.push(nested);
				}
				continue;
			}
			for (const inner of jsxNodesIn(ts, child.expression)) {
				out.push(...buildJsxNode(state, inner, source, anchor, depth, slot));
			}
		}
		return out;
	}
	return buildElement(state, node, source, anchor, depth, slot);
};

const finalizeNode = (node: DraftNode, state: BuildState): CanonicalHtmlNode => {
	const tailwindDecls =
		node.classTokens.length === 0 ? [] : tailwindToCssDecls(node.classTokens, "", node.origin.line).canonical;
	const decls = [...node.styledDecls, ...tailwindDecls];
	const children = node.children.map((child) => finalizeNode(child, state));
	const out: CanonicalHtmlNode = {
		tag: node.tag,
		writtenTag: node.writtenTag,
		attributes: node.attributes,
		children,
		line: node.origin.line + 1,
		origin: node.origin,
		...(node.codeName === undefined ? {} : { codeName: node.codeName }),
		...(node.via === undefined ? {} : { via: node.via }),
		...(node.component === undefined ? {} : { component: node.component }),
		...(node.reference === undefined ? {} : { reference: node.reference }),
		...(node.text === undefined ? {} : { text: node.text }),
		...(decls.length === 0 ? {} : { decls }),
	};
	void state;
	return out;
};

// --- the normalizer ---------------------------------------------------------------------------------

/**
 * The direct transformation: JSX source text -> the canonical HTML tree (§2.6).
 * `fileName` selects the parser's TSX mode; `opts.tagAliases` collapses the styled
 * wrappers the caller names — without it, the styled declarations found in the same
 * text collapse by their own `styled.<tag>` reading and carry their declarations.
 * Text nodes are discarded (a node keeps its direct text in `text`). When the text
 * holds no JSX, `canonical` is `null` and the reason is in `diagnostics`. The
 * relations of the tree come from the SAME call (§2.6): `call` (framework) per tag.
 */
export function reactHtmlToCanonicalTree(
	sourceText: string,
	fileName?: string,
	opts: ReactHtmlOptions = {},
): NormalizeResult<CanonicalHtmlTree | null> & { readonly relations: readonly Relation[] } {
	const ts = loadParser();
	const rootSourceFile = ts.createSourceFile(fileName ?? "markup.tsx", sourceText, ts.ScriptTarget.Latest, true, scriptKindOf(ts, fileName));
	        const fileIndex: SourceIndex =
                opts.fileSourceText === undefined
                        ? {
                                        sourceFile: rootSourceFile,
                                        fileName,
                                        localComponents: collectLocalComponents(ts, rootSourceFile),
                                        styled: collectStyled(ts, rootSourceFile),
                                }
                        : indexOfSource(ts, opts.fileSourceText, fileName);
        const aliases = createLookup<string>();
        for (const name of Object.keys(fileIndex.styled)) {
                const info = lookupOf(fileIndex.styled, name);
                if (info?.tag != null) setLookup(aliases, name, info.tag);
        }
	for (const name of Object.keys(opts.tagAliases ?? {})) {
		const tag = lookupOf(opts.tagAliases ?? {}, name);
		if (tag !== undefined) setLookup(aliases, name, tag);
	}
	const state: BuildState = {
		ts,
		opts,
		aliases,
		relations: [],
		nodeCount: 0,
		active: new Set<string>(),
		indexCache: new Map<string, SourceIndex>(),
	};
	const rootSource: BuildSource = {
		index: fileIndex,
		sourceFile: rootSourceFile,
		lineOffset: opts.lineOffset ?? 0,
		columnOffset: opts.columnOffset ?? 0,
		rootText: true,
	};
	const drafts: DraftNode[] = [];
	const visit = (node: TypeScript.Node): void => {
		if (drafts.length > 0) return;
		if (isJsxRoot(ts, node)) {
			drafts.push(...buildJsxNode(state, node, rootSource, null, 0, null));
			return;
		}
		node.forEachChild(visit);
	};
	rootSourceFile.forEachChild(visit);

	if (drafts.length === 0) {
		return {
			canonical: null,
			relations: state.relations,
			diagnostics: ["no JSX element found in the given text"],
			meta: { fileName: fileName ?? null },
		};
	}
	return {
		canonical: { roots: drafts.map((draft) => finalizeNode(draft, state)) },
		relations: state.relations,
		diagnostics: [],
		meta: { fileName: fileName ?? null },
	};
}
