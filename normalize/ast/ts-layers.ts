// packages/utils/normalize/ast/ts-layers.ts (stateless, 0 dependencies on ESLint/DB)
//
// Layer 1 of the normal form for TypeScript nodes (§2.6 "One rule for all source kinds",
// §4.0): the parser's own kind names, the parent/ancestor chain, the flat descendants list
// and the piece rule ("every named declaration at any nesting level is a piece"). The
// parser is the only source of kind names: no own vocabulary list lives here.

import type * as TypeScript from "typescript";

import type { Layer1Kind } from "../types";
import { loadRuntimeModule } from "../runtime";

type Parser = typeof TypeScript;

let parser: Parser | null = null;
const loadParser = (): Parser => {
	if (parser === null) parser = loadRuntimeModule<Parser>("typescript");
	return parser;
};

/**
 * The ONE parser of the normalizers: the typescript package this package's own tree
 * installs, loaded lazily by `@md-code/utils/normalize/runtime`. Every node read here
 * carries its parser's numeric SyntaxKind, so a caller that hands a node of ANOTHER
 * typescript instance (the one a ts-morph build embeds, for example) gets a kind no
 * `is*` predicate of this parser matches and the walk silently finds nothing.
 */
export const tsParser = (): Parser => loadParser();

/**
 * Parse one text with THE parser: `createSourceFile` of `tsParser()`, with the same
 * ScriptKind rule `tsModuleRelations` uses — a `.tsx` suffix is TSX, anything else TS.
 * `fileName` names the source file (a caller passing its own file key gets its name in
 * diagnostics); without one the codec's own default `source.ts` is used, as
 * `tsFunctionToCanonicalIr` uses.
 */
export const parseTsSource = (sourceText: string, fileName?: string): TypeScript.SourceFile => {
	const ts = loadParser();
	const scriptKind = fileName !== undefined && fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
	return ts.createSourceFile(fileName ?? "source.ts", sourceText, ts.ScriptTarget.Latest, true, scriptKind);
};

/**
 * One named declaration of a file — the piece rule of §2.6: every declaration statement
 * and every variable declarator at any nesting level is a piece. `node` is the declaration
 * node itself (`VariableDeclaration` for every `const/let/var` piece, the declaration
 * otherwise), so `kind.own` is always the declaration and never its initializer. Nested
 * declarations carry the enclosing named declaration's local key as their parent.
 */
export interface NamedDeclaration {
	readonly localKey: string;
	readonly name: string;
	readonly node: TypeScript.Node;
	readonly parentLocalKey: string | null;
	readonly kindCode: number;
	readonly lineStart: number;
	readonly lineEnd: number;
}

interface NodeWithJsDoc {
	readonly jsDoc?: readonly TypeScript.Node[];
}

let kindNames: Map<number, string> | null = null;

/**
 * The parser's own string for a SyntaxKind. TypeScript's reverse enum map keeps the last
 * alias of a numeric value, so the first key of the enum object is used instead (the
 * canonical name, e.g. `NumericLiteral` rather than `FirstLiteralToken`).
 */
const kindNameOf = (ts: Parser, kind: number): string => {
	if (kindNames === null) {
		kindNames = new Map<number, string>();
		for (const [name, value] of Object.entries(ts.SyntaxKind)) {
			if (typeof value === "number" && !kindNames.has(value)) kindNames.set(value, name);
		}
	}

	return kindNames.get(kind) ?? String(kind);
};

const parentOf = (node: TypeScript.Node): TypeScript.Node | null => {
	const parent = (node as { readonly parent?: TypeScript.Node }).parent;
	return parent === undefined ? null : parent;
};

const sourceFileOf = (ts: Parser, node: TypeScript.Node): TypeScript.SourceFile | null => {
	let current: TypeScript.Node | null = node;
	while (current !== null) {
		if (ts.isSourceFile(current)) return current;
		current = parentOf(current);
	}

	return null;
};

const startLineOf = (ts: Parser, sourceFile: TypeScript.SourceFile | null, node: TypeScript.Node): number => {
	if (sourceFile === null) return 1;
	const start = ts.isSourceFile(node) ? 0 : node.getStart(sourceFile);
	return sourceFile.getLineAndCharacterOfPosition(start).line + 1;
};

const endLineOf = (ts: Parser, sourceFile: TypeScript.SourceFile | null, node: TypeScript.Node): number => {
	if (sourceFile === null) return 1;
	return sourceFile.getLineAndCharacterOfPosition(node.end).line + 1;
};

const isPunctuationKind = (ts: Parser, kind: number): boolean =>
	kind >= ts.SyntaxKind.FirstPunctuation && kind <= ts.SyntaxKind.LastPunctuation;

const jsDocsOf = (ts: Parser, node: TypeScript.Node): readonly TypeScript.Node[] => {
	const docs: TypeScript.Node[] = [];
	const own = (node as NodeWithJsDoc).jsDoc;
	if (Array.isArray(own)) docs.push(...own);
	let current = parentOf(node);
	let steps = 0;
	while (current !== null && steps < 4) {
		const parentDocs = (current as NodeWithJsDoc).jsDoc;
		if (Array.isArray(parentDocs)) docs.push(...parentDocs);
		if (ts.isVariableStatement(current)) break;
		current = parentOf(current);
		steps += 1;
	}
	return docs;
};

/**
 * The parser's trivia kinds of the comments written above the node's statement:
 * a line comment before `const X = …` is leading trivia of the variable
 * statement, not a jsDoc entry. The declaration statement owns the trivia; the
 * kind names are the parser's own trivia kinds.
 */
const leadingCommentKindsOf = (ts: Parser, node: TypeScript.Node): readonly number[] => {
	const sourceFile = sourceFileOf(ts, node);
	if (sourceFile === null) return [];
	let statement = node;
	if (ts.isVariableDeclaration(node)) {
		let current = parentOf(node);
		let steps = 0;
		while (current !== null && steps < 3) {
			if (ts.isVariableStatement(current)) {
				statement = current;
				break;
			}
			current = parentOf(current);
			steps += 1;
		}
	}
	const ranges = ts.getLeadingCommentRanges(sourceFile.text, statement.getFullStart()) ?? [];
	return ranges.map((range) => range.kind);
};

const descendantsOf = (ts: Parser, root: TypeScript.Node): Layer1Kind["descendants"] => {
	const result: Array<{ readonly is: string; readonly depth: number }> = [];
	const visit = (node: TypeScript.Node, childDepth: number): void => {
		ts.forEachChild(node, (child) => {
			if (child.kind === ts.SyntaxKind.SyntaxList) {
				const syntaxChildren = (child as TypeScript.Node & { readonly children?: readonly TypeScript.Node[] }).children ?? [];
				for (const grandchild of syntaxChildren) {
					if (isPunctuationKind(ts, grandchild.kind)) continue;
					result.push({ is: kindNameOf(ts, grandchild.kind), depth: childDepth });
					visit(grandchild, childDepth + 1);
				}
				return;
			}
			if (isPunctuationKind(ts, child.kind)) return;
			result.push({ is: kindNameOf(ts, child.kind), depth: childDepth });
			visit(child, childDepth + 1);
		});
	};
	visit(root, 1);
	for (const doc of jsDocsOf(ts, root)) {
		result.push({ is: kindNameOf(ts, doc.kind), depth: 1 });
	}
	for (const kind of leadingCommentKindsOf(ts, root)) {
		result.push({ is: kindNameOf(ts, kind), depth: 1 });
	}
	return result;
};

const ownNameOf = (ts: Parser, node: TypeScript.Node): string | null => {
	if (ts.isVariableDeclaration(node)) {
		return ts.isIdentifier(node.name) ? node.name.text : node.name.getText();
	}
	if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
		const parent = parentOf(node);
		if (parent !== null && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
		if (ts.isFunctionExpression(node) && node.name !== undefined) return node.name.text;
		return null;
	}
	if (ts.isObjectLiteralExpression(node)) {
		const parent = parentOf(node);
		return parent !== null && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? parent.name.text : null;
	}
	if (ts.isSourceFile(node)) return null;
	const named = node as TypeScript.NamedDeclaration;
	if (named.name === undefined) return null;
	const name = named.name;
	return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : name.getText();
};

/**
 * The initializer of a variable declaration as layer 1 reads it (§2.6: `kind.own` is the
 * declaration, `kind.initializer` is what it is). `is` is the parser's own name of the
 * initializer node itself — a tagged template is read by its own node, never by the tag's
 * kind. `origin` is the called factory (`defineTheme`, `t.model`) or the tag text
 * (`styled.section`); `null` otherwise. A node that is not a variable declaration, or a
 * declaration without an initializer, has none.
 */
const initializerOf = (
	ts: Parser,
	node: TypeScript.Node,
	sourceFile: TypeScript.SourceFile | null,
): Layer1Kind["initializer"] => {
	if (!ts.isVariableDeclaration(node)) return null;
	const initializer = node.initializer;
	if (initializer === undefined) return null;
	const origin = ts.isTaggedTemplateExpression(initializer)
		? initializer.tag.getText(sourceFile ?? undefined)
		: ts.isCallExpression(initializer)
			? initializer.expression.getText(sourceFile ?? undefined)
			: null;
	return { is: kindNameOf(ts, initializer.kind), origin };
};

/** The layer-1 descriptor of one node, using the parser's own kind names (§4.0). */
export const layer1KindOf = (node: TypeScript.Node): Layer1Kind => {
	const ts = loadParser();
	const sourceFile = sourceFileOf(ts, node);
	const parent = parentOf(node);
	const ancestors: Array<{ readonly is: string }> = [];
	let current = parent;
	while (current !== null && ancestors.length < 8) {
		ancestors.push({ is: kindNameOf(ts, current.kind) });
		current = parentOf(current);
	}

	return {
		own: {
			is: kindNameOf(ts, node.kind),
			name: ownNameOf(ts, node),
			line: startLineOf(ts, sourceFile, node),
		},
		initializer: initializerOf(ts, node, sourceFile),
		parent: parent === null ? null : { is: kindNameOf(ts, parent.kind) },
		ancestors,
		descendants: descendantsOf(ts, node),
	};
};

/**
 * The value a primitive literal node writes, or `undefined` when the node is not one.
 * Layer 2 keeps this next to the initializer's parser kind and text (§2.6: for a value
 * piece the codec writes what the initializer says, it invents no normal form).
 */
export const primitiveValueOf = (node: TypeScript.Node): string | number | boolean | null | undefined => {
	const ts = loadParser();
	if (ts.isStringLiteralLike(node)) return node.text;
	if (ts.isNumericLiteral(node)) return Number(node.text);
	if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
	if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
	if (node.kind === ts.SyntaxKind.NullKeyword) return null;
	return undefined;
};

/** The name the parser gave a named declaration, or `null` when the node carries none. */
const declaredNameOf = (ts: Parser, node: TypeScript.Node): string | null => {
	const named = node as TypeScript.NamedDeclaration;
	const name = named.name;
	if (name === undefined) return null;
	if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
	return null;
};

/**
 * The piece rule of §2.6: every named declaration at any nesting level is a piece, with
 * no filter on its initializer. A declaration statement (function, class, interface, type
 * alias, enum, module) and every variable declarator are pieces when the parser gives
 * them a name; object literal members, enum members and imports carry no declaration of
 * the piece rule. Recognition uses the parser's generic declaration predicates, never a
 * list of SyntaxKind literals.
 */
export const namedDeclarationsOf = (sourceFile: TypeScript.Node): readonly NamedDeclaration[] => {
	const ts = loadParser();
	const root = sourceFileOf(ts, sourceFile) ?? (ts.isSourceFile(sourceFile) ? sourceFile : null);
	if (root === null) return [];
	const pieces: NamedDeclaration[] = [];
	// `local_key` is unique per (namespace, file, local_key): two declarations with
	// the same name in one file get a numbered key, and a nested piece's parent link
	// names the parent's actual key.
	const usedKeys = new Map<string, number>();
	const keyOf = (name: string): string => {
		const seen = usedKeys.get(name) ?? 0;
		usedKeys.set(name, seen + 1);
		return seen === 0 ? name : `${name}#${seen + 1}`;
	};

	const visit = (node: TypeScript.Node, parentLocalKey: string | null): void => {
		const isDeclarationNode = ts.isVariableDeclaration(node) || ts.isDeclarationStatement(node);
		const name = isDeclarationNode ? declaredNameOf(ts, node) : null;
		let nextParent = parentLocalKey;
		if (name !== null) {
			const localKey = keyOf(name);
			pieces.push({
				localKey,
				name,
				node,
				parentLocalKey,
				kindCode: node.kind,
				lineStart: startLineOf(ts, root, node),
				lineEnd: endLineOf(ts, root, node),
			});
			nextParent = localKey;
		}
		ts.forEachChild(node, (child) => visit(child, nextParent));
	};

	ts.forEachChild(root, (child) => visit(child, null));

	return pieces;
};