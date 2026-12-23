// packages/utils/normalize/ast/entity.ts (stateless, 0 dependencies on ESLint/DB)
//
// The entity normalizer of §2.6 (row "Entity"): a class, an interface, a type
// alias and an object literal are brought to ONE shape — `CanonicalEntityShape`.
// A property and a method are ONE member of `members` (one category, not two
// lists); an `extends` chain is unfolded: a member of `_B1` is a member of the
// entity that inherits it (the `duplicates.md` example B — `interface _B0.._B5` +
// `type FileContext = _F<_B5>` — yields the same 14 members as the type literal
// A). `extends` and `implements` are NOT identified with each other: they are
// two different `declare` relations of §4.3.
//
// The module is domain-blind: no product name, no ESLint/DB import. It reads the
// language only — the same lazy parser as `ts-canonical-ir.ts` (`typescript` is
// the package's own dependency, loaded through `createRequire`), never ts-morph,
// which is not a dependency of this package. The type kind of a member is taken
// from the member's own declaration as the source wrote it (layer 1); which
// members EXIST is asked of the compiler's type checker, because only it unfolds
// an `extends` chain written through a conditional or a mapped type.

import type * as TypeScript from "typescript";

import type { NormalizeResult, OriginSpan, Relation } from "../types";
import { spanOfNode } from "../span";
import { loadRuntimeModule } from "../runtime";

// --- parser: lazy loading from the caller's installation -----------------------------------
//
// The same pattern as `ts-canonical-ir.ts`: a caller that never asks for the
// entity form does not load the parser. Types come from `import type`, values
// from the lazily loaded module.

type Parser = typeof TypeScript;

let parser: Parser | null = null;
const loadParser = (): Parser => {
	if (parser === null) parser = loadRuntimeModule<Parser>("typescript");
	return parser;
};

// --- the canonical form ------------------------------------------------------------------------

/** One parameter of a method member, as the source wrote it. */
export interface CanonicalMethodParam {
	readonly name: string;
	/** The type of the parameter as written; `"unknown"` when the source gave none. */
	readonly type: string;
}

/**
 * One member of the shape: a property or a method — ONE category
 * (§2.6: "property and method — one member"). `kind` says which of the two a member is; the rest is what
 * the source wrote.
 */
export interface CanonicalPropertyMember {
	readonly kind: "property";
	readonly name: string;
	readonly optional: boolean;
	readonly readonly: boolean;
	/** The type as written, machine paths stripped; `"unknown"` when there is none. */
	readonly type: string;
	/** The runtime literal of an object-literal/enum member, when it is a literal (§6 item 12). */
	readonly value?: string | number | boolean | null;
	/** The member's own place (0-based line). ABSENT for a member the type
	 * checker synthesized — a mapped-type or computed key has no written
	 * name, and the codec never invents a line for it (§5.0: a member the
	 * source did not write carries no place). */
	readonly line?: number;
	/** The span of the member NAME as written (0-based, end exclusive). Absent
	 * with `line`. */
	readonly origin?: OriginSpan;
}

export interface CanonicalMethodMember {
	readonly kind: "method";
	readonly name: string;
	readonly optional: boolean;
	readonly readonly: boolean;
	readonly params: readonly CanonicalMethodParam[];
	/** The return type as written; `"void"` when the source gave none. */
	readonly returnType: string;
	/** The member's own place (0-based line). Absent for a checker-synthesized
	 * member that has no written name (§5.0). */
	readonly line?: number;
	/** The span of the member NAME as written (0-based, end exclusive). Absent
	 * with `line`. */
	readonly origin?: OriginSpan;
}

export type CanonicalEntityMember = CanonicalPropertyMember | CanonicalMethodMember;

/**
 * The normal form of ONE entity (§2.6). `kind` is the declaration's own word, as
 * written — a name from the parser's vocabulary, not a list of this code; the
 * member kinds are the same. `extends` holds the base names of the inheritance
 * clause as the source wrote them; the relations carry them as `declare` edges.
 */
export interface CanonicalEntityShape {
	/** The name the source gave the declaration. */
	readonly name: string;
	/** What the source declared: `interface` | `class` | `type` | `object`. */
	readonly kind: string;
	/** Property and method members in ONE list, in the order the source wrote them. */
	readonly members: readonly CanonicalEntityMember[];
	/** The bases of the inheritance clause, as written. */
	readonly extends: readonly string[];
	/** The interfaces the declaration implements, as written. */
	readonly implements: readonly string[];
	readonly lineStart: number;
	readonly lineEnd: number;
	/** The span of the declared NAME (0-based, end exclusive). */
	readonly origin: OriginSpan;
}

// --- type text -----------------------------------------------------------------------------------

/**
 * The ONE place a type string loses a machine path: a type the compiler resolved
 * through a module is printed by TypeScript as `import("/abs/path").Name` — the
 * path names the machine, never the type. The imported NAME is what two checkouts
 * can compare, so the path is dropped here.
 */
const sanitizeTypeText = (text: string): string =>
	text
		.replace(/import\(\s*"[^"]*"\s*\)\./g, "")
		.replace(/import\(\s*"[^"]*"\s*\)/g, "import");

/**
 * The caller's view of the file: `file` is the parse the caller handed the codec
 * and `entityName` the entity under normalization. The codec asks it for the
 * member list BEFORE the checker, because the caller's file carries the base
 * declarations a per-declaration text does not.
 */
interface SourceChain {
	readonly file: TypeScript.SourceFile;
	readonly entityName: string;
}

/**
 * Unfolds the entity's heritage chain and returns every member as the SOURCE wrote
 * it — bases first, then each inheritor's own members in declaration order; a
 * member a base re-declares keeps the MOST-derived declaration's wording. A
 * type-alias base contributes the member sequence of the type it names (walking
 * that type's own `extends` chain). A base the file does not declare is a
 * BOUNDARY: its members are not walked — they belong to a library or global type,
 * not to this entity — so the chain stops at the boundary and the entity's members
 * are its declared body plus the same-file bases' bodies. `null` is returned only
 * when the entity itself is not a declaration the syntax can read.
 */
const unfoldChainMembers = (
	ts: Parser,
	file: TypeScript.SourceFile,
	entityName: string,
): readonly (readonly [name: string, declaration: TypeScript.Node, optional: boolean])[] | null => {
	const classOrInterfaces = new Map<string, TypeScript.Node>();
	const typeAliases = new Map<string, TypeScript.TypeAliasDeclaration>();
	const collect = (node: TypeScript.Node): void => {
		if ((ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node)) && node.name !== undefined) {
			classOrInterfaces.set(node.name.text, node);
		} else if (ts.isTypeAliasDeclaration(node)) {
			typeAliases.set(node.name.text, node);
		}
		node.forEachChild(collect);
	};
	file.forEachChild(collect);

	const memberNameOf = (decl: TypeScript.Node): string | null => {
		const name = ts.isPropertyDeclaration(decl) || ts.isPropertySignature(decl)
			? ts.isIdentifier(decl.name) ? decl.name.text : null
			: ts.isMethodDeclaration(decl) || ts.isMethodSignature(decl)
				? ts.isIdentifier(decl.name) ? decl.name.text : null
				: ts.isGetAccessorDeclaration(decl) || ts.isSetAccessorDeclaration(decl)
					? ts.isIdentifier(decl.name) ? decl.name.text : null
					: null;
		return name;
	};
	/** Every property/method member one declaration writes, in source order. */
	const membersOf = (decl: TypeScript.Node): readonly TypeScript.Node[] | null => {
		if (ts.isInterfaceDeclaration(decl) || ts.isClassDeclaration(decl)) return decl.members;
		if (ts.isTypeAliasDeclaration(decl)) {
			if (ts.isTypeLiteralNode(decl.type)) return decl.type.members;
			// An alias whose body is a reference delegates to the type it names;
			// anything else (mapped, conditional) is the checker's answer, not the syntax
			// reader's.
			if (ts.isTypeReferenceNode(decl.type)) {
				const baseName = ts.isIdentifier(decl.type.typeName) ? decl.type.typeName.text : null;
				if (baseName === null) return null;
				const base = typeAliases.get(baseName) ?? classOrInterfaces.get(baseName);
				return base === undefined ? null : membersOf(base);
			}
			return null;
		}
		return null;
	};
	const pushMembers = (
		decl: TypeScript.Node,
		seen: Set<string>,
		ordered: (readonly [string, TypeScript.Node, boolean])[],
	): void => {
		const members = membersOf(decl);
		if (members === null) return;
		for (const member of members) {
			if (!ts.isPropertyDeclaration(member) && !ts.isPropertySignature(member) && !isMethodNode(member)) continue;
			const name = memberNameOf(member);
			if (name === null) continue;
			seen.add(name);
			ordered.push([name, member, (ts.isPropertyDeclaration(member) || ts.isPropertySignature(member)) && member.questionToken !== undefined]);
		}
	};
	const ordered: (readonly [string, TypeScript.Node, boolean])[] = [];
	const seen = new Set<string>();
	/** Follows type-argument chains (`_F<_B5>` -> `_B5`) and walks the named declaration. */
	const unfoldDecl = (decl: TypeScript.Node, depth: number): boolean => {
		if (depth > 100) throw new Error("heritage chain too deep");
		if (ts.isTypeAliasDeclaration(decl)) {
			// An alias whose type is a reference names another declaration; the
			// reference's type argument is the chain's next link (`_F<_B5>` -> `_B5`).
			const reference = ts.isTypeReferenceNode(decl.type) ? decl.type : null;
			if (reference !== null) {
				const typeArguments = reference.typeArguments;
				const nextLink = typeArguments !== undefined && typeArguments.length > 0 ? typeArguments[0] : null;
				const nextName = nextLink === null
					? (ts.isIdentifier(reference.typeName) ? reference.typeName.text : reference.getText())
					: nextLink.getText();
				const resolved = classOrInterfaces.get(nextName) ?? typeAliases.get(nextName);
				if (resolved === undefined) return false;
				return unfoldDecl(resolved, depth + 1);
			}
			const literalMembers = ts.isTypeLiteralNode(decl.type) ? decl.type.members : null;
			if (literalMembers === null) {
				// The body is not literal and not a reference (a conditional, a mapped
				// type, a union): the syntax reader does not walk it — the checker's
				// list stands.
				return false;
			}
			for (const member of literalMembers) {
				if (!ts.isPropertyDeclaration(member) && !ts.isPropertySignature(member) && !isMethodNode(member)) continue;
				const name = memberNameOf(member);
				if (name === null || seen.has(name)) continue;
				seen.add(name);
				ordered.push([name, member, (ts.isPropertyDeclaration(member) || ts.isPropertySignature(member)) && member.questionToken !== undefined]);
			}
			return true;
		}
		if (ts.isInterfaceDeclaration(decl) || ts.isClassDeclaration(decl)) {
			const bases: string[] = [];
			for (const clause of decl.heritageClauses ?? []) {
				if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
				for (const type of clause.types) {
					bases.push(ts.isIdentifier(type.expression) ? type.expression.text : type.getText());
				}
			}
			for (const base of bases) {
				const baseDecl = classOrInterfaces.get(base) ?? typeAliases.get(base);
				if (baseDecl === undefined) {
					// A base the file does not declare is a BOUNDARY: it is a library
					// or global type, and its members are not this entity's. That base
					// contributes nothing — the entity's members are its declared body
					// plus the bodies of the same-file bases.
					continue;
				}
				if (!unfoldDecl(baseDecl, depth + 1)) return false;
			}
			pushMembers(decl, seen, ordered);
			return true;
		}
		return false;
	};
	const entity = classOrInterfaces.get(entityName) ?? typeAliases.get(entityName);
	if (entity === undefined) return null;
	if (!unfoldDecl(entity, 0)) return null;
	return ordered;
};

/** The type text as the source wrote it, machine path stripped. */
const typeTextOfNode = (node: TypeScript.TypeNode | undefined): string =>
	node === undefined ? "unknown" : sanitizeTypeText(node.getText());

/** The runtime literal a node writes, or `undefined` when it is not a literal. */
const literalValueOf = (ts: Parser, node: TypeScript.Node | undefined): string | number | boolean | null | undefined => {
	if (node === undefined) return undefined;
	if (ts.isStringLiteralLike(node)) return node.text;
	if (ts.isNumericLiteral(node)) return Number(node.text);
	if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
	if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
	if (node.kind === ts.SyntaxKind.NullKeyword) return null;
	return undefined;
};

/** The runtime type word of a literal value. */
const literalTypeOf = (value: string | number | boolean | null): string =>
	value === null ? "null" : typeof value;

// --- one member from a declaration -------------------------------------------------------------

const lineOf = (sourceFile: TypeScript.SourceFile, node: TypeScript.Node): number =>
	sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;

const hasReadonlyModifier = (node: TypeScript.Node): boolean => {
	const ts = loadParser();
	const modifiers = (node as { readonly modifiers?: readonly { readonly kind: number }[] }).modifiers ?? [];
	return modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword);
};

/** Is the declaration one of the METHOD kinds? */
const isMethodNode = (node: TypeScript.Node): boolean => {
	const ts = loadParser();
	return (
		ts.isMethodDeclaration(node) ||
		ts.isMethodSignature(node) ||
		ts.isGetAccessorDeclaration(node) ||
		ts.isSetAccessorDeclaration(node)
	);
};

/**
 * A member from the declaration that carries it: its name, kind, type and line come
 * from that declaration AS WRITTEN (layer 1). `optional` is the caller's reading of
 * the question token.
 */
const memberFromDeclaration = (
	ts: Parser,
	sourceFile: TypeScript.SourceFile,
	decl: TypeScript.Node,
	optional: boolean,
	resolvedType?: string,
): CanonicalEntityMember | null => {
	const named = ts.isPropertyDeclaration(decl) || ts.isPropertySignature(decl) || ts.isMethodDeclaration(decl) || ts.isMethodSignature(decl) || ts.isGetAccessorDeclaration(decl) || ts.isSetAccessorDeclaration(decl) || ts.isPropertyAssignment(decl) || ts.isEnumMember(decl);
	if (!named) return null;
	const nameNode = (decl as TypeScript.NamedDeclaration).name;
	if (nameNode === undefined) return null;
	const name = ts.isIdentifier(nameNode) || ts.isStringLiteral(nameNode) ? nameNode.text : nameNode.getText();

	const line = lineOf(sourceFile, decl);
	const origin = spanOfNode(sourceFile, nameNode);
	// A getter is a READ-ONLY member: it exposes a value under a name, exactly like
	// a readonly field.
	const readonly = hasReadonlyModifier(decl) || ts.isGetAccessorDeclaration(decl);

	if (isMethodNode(decl)) {
		const isSignature = ts.isMethodSignature(decl);
		const params = ts.isMethodDeclaration(decl) || isSignature
			? decl.parameters.map((param) => ({
					name: ts.isIdentifier(param.name) ? param.name.text : param.name.getText(),
					type: typeTextOfNode(param.type),
				}))
			: [];
		const returnType = ts.isMethodDeclaration(decl) || isSignature ? typeTextOfNode(decl.type) : "void";
		return { kind: "method", name, optional, readonly, params, returnType, line, origin };
	}

	// A property: its declared type; for an object-literal or enum member with a
	// literal initializer, the literal's runtime type and the literal itself (§6 item 12).
	let type = "unknown";
	let value: string | number | boolean | null | undefined;
	if (ts.isPropertyDeclaration(decl) || ts.isPropertySignature(decl)) {
		type = resolvedType ?? typeTextOfNode(decl.type);
	} else if (ts.isPropertyAssignment(decl)) {
		if (ts.isFunctionLike(decl.initializer)) type = "function";
		else {
			value = literalValueOf(ts, decl.initializer);
			type = value !== undefined ? literalTypeOf(value) : "unknown";
		}
	} else if (ts.isEnumMember(decl)) {
		value = literalValueOf(ts, decl.initializer);
		type = value !== undefined ? literalTypeOf(value) : "unknown";
	}
	return {
		kind: "property",
		name,
		optional,
		readonly,
		type,
		...(value === undefined ? {} : { value }),
		line,
		origin,
	};
};

// --- entity lookup ------------------------------------------------------------------------------

/** Is the node a declaration the entity codec can normalize? */
const isEntityNode = (ts: Parser, node: TypeScript.Node): boolean => {
	if (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)) return true;
	if (!ts.isVariableDeclaration(node)) return false;
	if (node.initializer === undefined) return false;
	return ts.isObjectLiteralExpression(node.initializer);
};

/** The kind word of an entity, as the source declared it. */
const kindOfEntity = (ts: Parser, node: TypeScript.Node): string => {
	if (ts.isClassDeclaration(node)) return "class";
	if (ts.isInterfaceDeclaration(node)) return "interface";
	if (ts.isTypeAliasDeclaration(node)) return "type";
	if (ts.isEnumDeclaration(node)) return "enum";
	return "object";
};

/** The name the declaration carries, as the source wrote it. */
const declaredNameOf = (ts: Parser, node: TypeScript.Node): string => {
	if (ts.isVariableDeclaration(node)) return ts.isIdentifier(node.name) ? node.name.text : node.name.getText();
	// The name of a class, interface, type alias or enum is an Identifier as the
	// parser types it (a class declaration may be `export default class` — nameless).
	if (ts.isClassDeclaration(node)) return node.name?.text ?? "";
	if (ts.isInterfaceDeclaration(node)) return node.name.text;
	if (ts.isTypeAliasDeclaration(node)) return node.name.text;
	if (ts.isEnumDeclaration(node)) return node.name.text;
	return "";
};

/**
 * The entity the codec normalizes: the declaration that carries `name` when a name
 * is given, otherwise the first entity-like declaration of the file (the same
 * "first piece of the text" reading as `tsFunctionToCanonicalIr` takes of a
 * function — a caller that needs a specific entity passes its name).
 *
 * One file can declare the same name TWICE (two `const fetchOptions = { … }` in
 * one file — the localKey numbering of the declaration walker gives them
 * `fetchOptions` and `fetchOptions#2`). `occurrence` selects WHICH of the matching
 * declarations the codec normalizes: 0-based among the entities that carry `name`
 * in source order, `undefined` (no occurrence asked) keeps the first-match default.
 * A `startLine` pin (0-based line of the declaration start) selects by place and
 * outranks the count: a caller that walks declarations already knows every
 * occurrence's line.
 */
const findEntity = (
	ts: Parser,
	sourceFile: TypeScript.SourceFile,
	name: string | undefined,
	occurrence?: number | undefined,
	startLine?: number | undefined,
): TypeScript.Node | null => {
	const matching: TypeScript.Node[] = [];
	const collect = (node: TypeScript.Node): void => {
		if (isEntityNode(ts, node)) {
			const declared = declaredNameOf(ts, node);
			if (name === undefined || declared === name) matching.push(node);
		}
		node.forEachChild(collect);
	};
	sourceFile.forEachChild(collect);
	if (matching.length === 0) return null;
	if (startLine !== undefined) {
		const pinned = matching.find(
			(candidate) => sourceFile.getLineAndCharacterOfPosition(candidate.getStart(sourceFile)).line === startLine,
		);
		return pinned ?? matching[0] ?? null;
	}
	const index = occurrence ?? 0;
	if (index < 0 || index >= matching.length) return null;
	return matching[index] ?? null;
};

// --- the heritage relations ----------------------------------------------------------------------

/**
 * The relations ONE declaration carries (§2.6, the entity row): `declare` with the
 * `extends` subkind for every base of the inheritance clause and `declare` with the
 * `implements` subkind for every implemented interface. `extends` and `implements`
 * are different edges — they are never merged. The target is written as the source
 * wrote it; resolving a target to a file, a package or a global is the plugin's job
 * (§1.3), not of the codec.
 */
const heritageRelationsOf = (
	ts: Parser,
	sourceFile: TypeScript.SourceFile,
	name: string,
	node: TypeScript.Node,
): Relation[] => {
	if (!ts.isClassDeclaration(node) && !ts.isInterfaceDeclaration(node)) return [];
	const relations: Relation[] = [];
	for (const clause of node.heritageClauses ?? []) {
		const subkind = clause.token === ts.SyntaxKind.ExtendsKeyword ? "extends" : clause.token === ts.SyntaxKind.ImplementsKeyword ? "implements" : null;
		if (subkind === null) continue;
		for (const base of clause.types) {
			relations.push({
				from: name,
				kind: "declare",
				subkind,
				target: base.getText(),
				line: lineOf(sourceFile, base),
			});
		}
	}
	return relations;
};

const stateRelationsOf = (
	ts: Parser,
	sourceFile: TypeScript.SourceFile,
	from: string,
	root: TypeScript.Node,
): Relation[] => {
	const relations: Relation[] = [];
	const seen = new Set<string>();
	const push = (kind: "read" | "mutate", target: string, node: TypeScript.Node): void => {
		const key = `${kind}\u0000${target}`;
		if (seen.has(key)) return;
		seen.add(key);
		relations.push({ from, kind, subkind: null, target, line: lineOf(sourceFile, node) });
	};
	const parentOf = (node: TypeScript.Node): TypeScript.Node | undefined =>
		(node as { readonly parent?: TypeScript.Node }).parent;
	const assignmentTargetOf = (node: TypeScript.Node): TypeScript.Expression | null => {
		if (!ts.isBinaryExpression(node)) return null;
		if (node.operatorToken.kind < ts.SyntaxKind.FirstAssignment || node.operatorToken.kind > ts.SyntaxKind.LastAssignment) return null;
		const left = node.left;
		return ts.isPropertyAccessExpression(left) || ts.isElementAccessExpression(left) ? left : null;
	};
	const visit = (node: TypeScript.Node): void => {
		const assignmentTarget = assignmentTargetOf(node);
		if (assignmentTarget !== null) push("mutate", assignmentTarget.getText(sourceFile), assignmentTarget);
		if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
			const parent = parentOf(node);
			const isNestedAccess =
				parent !== undefined &&
				(ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) &&
				(ts.isPropertyAccessExpression(node) ? parent.expression === node : parent.expression === node);
			const isCallee =
				parent !== undefined &&
				((ts.isCallExpression(parent) && parent.expression === node) ||
					(ts.isNewExpression(parent) && parent.expression === node));
			const isWriteLeft =
				parent !== undefined &&
				ts.isBinaryExpression(parent) &&
				parent.left === node &&
				parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
				parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
			const isTag =
				parent !== undefined &&
				ts.isTaggedTemplateExpression(parent) &&
				parent.tag === node;
			if (!isNestedAccess && !isCallee && !isWriteLeft && !isTag) {
				push("read", node.getText(sourceFile), node);
			}
		}
		node.forEachChild(visit);
	};
	visit(root);
	return relations;
};

// --- the members -----------------------------------------------------------------------------------

/**
 * A type alias whose body is NOT a type literal and NOT a type reference to a declared
 * type carries no members — the checker's answer for such a body is a primitive's
 * prototype (a string union gets `String.prototype`'s 52 methods), not the entity's:
 * the union of string literals types as `string`, `typeof x` as the value's type,
 * `[string, number]` as the tuple's. Members of a union are not one shape, so a
 * union of type literals is memberless too. `extends`/`implements` stay empty for an
 * alias as today.
 */
const isMemberlessAliasBody = (ts: Parser, type: TypeScript.TypeNode): boolean => {
	const inner = ts.isParenthesizedTypeNode(type) ? type.type : type;
	if (ts.isTypeLiteralNode(inner) || ts.isTypeReferenceNode(inner)) return false;
	const isKeywordType = inner.kind === ts.SyntaxKind.StringKeyword || inner.kind === ts.SyntaxKind.NumberKeyword ||
		inner.kind === ts.SyntaxKind.BooleanKeyword || inner.kind === ts.SyntaxKind.AnyKeyword ||
		inner.kind === ts.SyntaxKind.UnknownKeyword || inner.kind === ts.SyntaxKind.NullKeyword ||
		inner.kind === ts.SyntaxKind.UndefinedKeyword || inner.kind === ts.SyntaxKind.VoidKeyword ||
		inner.kind === ts.SyntaxKind.NeverKeyword || inner.kind === ts.SyntaxKind.SymbolKeyword ||
		inner.kind === ts.SyntaxKind.BigIntKeyword || inner.kind === ts.SyntaxKind.ObjectKeyword;
	return (
		ts.isUnionTypeNode(inner) ||
		isKeywordType ||
		ts.isLiteralTypeNode(inner) ||
		ts.isTupleTypeNode(inner) ||
		ts.isArrayTypeNode(inner) ||
		ts.isMappedTypeNode(inner) ||
		ts.isConditionalTypeNode(inner) ||
		ts.isTemplateLiteralTypeNode(inner) ||
		ts.isTypeOperatorNode(inner) ||
		ts.isTypeQueryNode(inner) ||
		ts.isIndexedAccessTypeNode(inner) ||
		ts.isImportTypeNode(inner)
	);
};

/**
 * The members the checker unfolds for the entity: property and method as ONE list
 * (§2.6). Only the type checker can answer "which members EXIST" when the source
 * reaches members through a conditional or a mapped type (`type FileContext =
 * _F<_B5>`) — it walks the `extends` chain and gathers the members of every base
 * under the names they were declared with. `null` means the checker could not be
 * built for this text or found no members; the syntax reading then answers.
 *
 * `syntaxOrder` is the member sequence the source wrote, when that text holds the
 * declaration (`type FileContext = _B5` next to `_B5` itself): the checker's
 * unfolded list is then PROJECTED over that sequence — name, kind and optionality
 * come from the checker, but the order and each entry's wording come from the
 * file, so two spellings of one shape normalize to one member list.
 */
/**
 * The members the checker unfolds for the entity: property and method as ONE list
 * (§2.6). Only the type checker can answer "which members EXIST" when the source
 * reaches members through a conditional or a mapped type (`type FileContext =
 * _F<_B5>`) — it walks the `extends` chain and gathers the members of every base
 * under the names they were declared with. `null` means the checker could not be
 * built for this text or found no members; the syntax reading then answers.
 *
 * `chain` is the caller's file: `entityToCanonicalShape` hands the parse it already
 * holds, so the unfolded member list is rebuilt from the DECLARATIONS THE FILE
 * WROTE — the file's order and wording, the checker's existence. When the file's
 * chain cannot be read (a base the syntax does not reach), `null` falls through to
 * the checker's own unfolded list.
 */
const checkerMembersOf = (
	ts: Parser,
	sourceText: string,
	probeName: string,
	node: TypeScript.Node,
	chain: SourceChain | null,
	selection?: { readonly occurrence?: number | undefined; readonly startLine?: number | undefined },
): readonly CanonicalEntityMember[] | null => {
	try {
		const options: TypeScript.CompilerOptions = {
			target: ts.ScriptTarget.Latest,
			module: ts.ModuleKind.None,
			jsx: ts.JsxEmit.Preserve,
			noResolve: true,
			skipLibCheck: true,
			strict: true,
		};
		const host = ts.createCompilerHost(options);
		const getSourceFile = host.getSourceFile.bind(host);
		const scriptKind = probeName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
		// The checker parses its OWN copy of the text: every node, symbol and line
		// below belongs to `probeFile`, never to the caller's parse.
		host.getSourceFile = (name, languageVersion, onError, shouldCreateNewSourceFile) =>
			name === probeName
				? ts.createSourceFile(probeName, sourceText, languageVersion, true, scriptKind)
				: getSourceFile(name, languageVersion, onError, shouldCreateNewSourceFile);
		const program = ts.createProgram([probeName], options, host);
		const probeFile = program.getSourceFile(probeName);
		if (probeFile === null || probeFile === undefined) return null;
		const checker = program.getTypeChecker();
		// InTypeAlias expands an alias to its body (`_Opt<string>` -> `string | undefined`)
		// so two spellings of one member type print the same type text.
		const typeFlags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias;
		// The checker parses its OWN copy of `sourceText`, so positions are NOT shared
		// with the caller's parse; the entity is re-selected there by NAME plus the
		// SAME selection the caller asked for (occurrence index and, when given, the
		// 0-based start line — identical text, identical parse) — the name match alone
		// would hand the FIRST declaration when a file declares the name twice.
		const entity = findEntity(ts, probeFile, declaredNameOf(ts, node), selection?.occurrence, selection?.startLine);
		if (entity === null) return null;
		const type = ts.isTypeAliasDeclaration(entity)
			? checker.getTypeFromTypeNode(entity.type)
			: ts.isVariableDeclaration(entity) && entity.initializer !== undefined
				? checker.getTypeAtLocation(entity.initializer)
				: checker.getTypeAtLocation(entity);
		const properties = type.getProperties();
		if (properties.length === 0) return null;
		if (chain !== null) {
			// The caller's file carries the declarations the entity inherits from
			// (`type FileContext = _F<_B5>` next to `_B0.._B5`). The member list is
			// rebuilt from THOSE declarations in the file's own order — but only
			// when the checker confirms the chain unfolds to exactly these members:
			// the checker answers "which members EXIST", the file answers in which
			// order and with which wording. When a name the file unfolded is not a
			// member the checker gathered, the file's reading is wrong and the
			// checker's own list stands. A base outside the file is left out of the
			// unfold, so the entity of such a base does NOT unfold to the checker's
			// full list and this gate sends it to the syntax reading of the declared
			// body.
			const unfolded = unfoldChainMembers(ts, chain.file, chain.entityName);
			if (unfolded !== null) {
				// The file's unfolded names and the checker's gathered names must be
				// the SAME set. The list is ordered by NAME, not by where each member
				// sits in the file: two spellings of one shape — one literal block,
				// one `extends` chain — must normalize to the SAME member list, and a
				// name is the only order both spellings share. The wording of each
				// member stays the file's own declaration.
				const checkerNames = new Set(properties.map((property) => property.getName()));
				const fileNames = new Set(unfolded.map(([name]) => name));
				if (unfolded.length !== checkerNames.size || unfolded.length !== fileNames.size) return null;
				for (const name of properties.map((property) => property.getName())) {
					if (!fileNames.has(name)) return null;
				}
				const declarationByName = new Map(unfolded.map(([name, declaration, optional]) => [name, { declaration, optional }]));
				const ordered: CanonicalEntityMember[] = [];
				for (const property of [...properties].sort((a, b) => a.getName().localeCompare(b.getName()))) {
					const name = property.getName();
					const fromFile = declarationByName.get(name);
					if (fromFile === undefined) return null;
					const checkerDeclaration = property.valueDeclaration ?? fromFile.declaration;
					const resolvedType = sanitizeTypeText(
						checker.typeToString(checker.getTypeOfSymbolAtLocation(property, checkerDeclaration), undefined, typeFlags),
					);
					const built = memberFromDeclaration(ts, chain.file, fromFile.declaration, fromFile.optional, resolvedType);
					if (built === null) return null;
					ordered.push(built);
				}
				return ordered;
			}
		}
		const members: CanonicalEntityMember[] = [];
		for (const property of properties) {
			const declaration = property.valueDeclaration ?? property.declarations?.[0];
			const optional = (property.flags & ts.SymbolFlags.Optional) !== 0;
			// A member whose declaration is NOT the probe file's own — a checker-
			// synthesized member (mapped type, computed key, `declaration` is
			// undefined) or a declaration written elsewhere (a `RequestInit`'s
			// members resolve to lib.dom) — has no written place inside THIS
			// text: positions of such a declaration are positions of ANOTHER
			// source file and read against the probe file are garbage. The
			// codec publishes NO line and NO origin for it (§5.0: a member the
			// source did not write carries no place); the record's own members
			// keep theirs, unchanged.
			const ownDeclaration = declaration !== undefined && declaration.getSourceFile() === probeFile;
			if (!ownDeclaration) {
				members.push({
					kind: "property",
					name: property.getName(),
					optional,
					readonly: false,
					type: sanitizeTypeText(
						declaration === undefined
							? checker.typeToString(checker.getTypeOfSymbol(property), undefined, typeFlags)
							: checker.typeToString(
									checker.getTypeOfSymbolAtLocation(property, declaration),
									undefined,
									typeFlags,
								),
					),
				});
				continue;
			}
			// The member's type text comes from the checker: aliases such as
			// `_Opt<string>` print the resolved type, the same text `string` prints.
			const resolvedType = sanitizeTypeText(
				checker.typeToString(checker.getTypeOfSymbolAtLocation(property, declaration), undefined, typeFlags),
			);
			const built = memberFromDeclaration(ts, probeFile, declaration, optional, resolvedType);
			if (built !== null) members.push(built);
		}
		return members;
	} catch {
		return null;
	}
};

/**
 * The members from the declaration's own syntax: the members the source wrote,
 * with inheritance left unfolded. This is the fallback of `membersOfEntity` — for
 * texts the checker cannot be built for, and for the source order of the members
 * a declaration carries directly.
 */
const syntaxMembersOf = (
	ts: Parser,
	sourceFile: TypeScript.SourceFile,
	node: TypeScript.Node,
): readonly CanonicalEntityMember[] => {
	const members: CanonicalEntityMember[] = [];
	if (ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type)) {
		for (const declared of node.type.members) {
			if (!ts.isPropertySignature(declared) && !ts.isMethodSignature(declared)) continue;
			const built = memberFromDeclaration(ts, sourceFile, declared, declared.questionToken !== undefined);
			if (built !== null) members.push(built);
		}
		return members;
	}
	if (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) {
		for (const declared of node.members) {
			if (!ts.isPropertyDeclaration(declared) && !ts.isPropertySignature(declared) && !isMethodNode(declared)) continue;
			const optional = ts.isPropertyDeclaration(declared) || ts.isPropertySignature(declared)
				? declared.questionToken !== undefined
				: false;
			const built = memberFromDeclaration(ts, sourceFile, declared, optional);
			if (built !== null) members.push(built);
		}
		return members;
	}
	if (ts.isVariableDeclaration(node) && node.initializer !== undefined && ts.isObjectLiteralExpression(node.initializer)) {
		for (const declared of node.initializer.properties) {
			if (!ts.isPropertyAssignment(declared)) continue;
			const built = memberFromDeclaration(ts, sourceFile, declared, false);
			if (built !== null) members.push(built);
		}
		return members;
	}
	if (ts.isEnumDeclaration(node)) {
		for (const declared of node.members) {
			const built = memberFromDeclaration(ts, sourceFile, declared, false);
			if (built !== null) members.push(built);
		}
	}
	return members;
};

// --- the normalizer -------------------------------------------------------------------------------

/**
 * §5.0 "Элемент вне записи": a member whose declaration lies outside the record's
 * own lines (`{ ...prev }` unfolding an interface declared elsewhere in the file)
 * takes the record's first line as its place. A member the checker synthesized
 * carries NO place at all and stays placeless — it never borrows a line.
 */
const clampMemberPlaces = (
	members: readonly CanonicalEntityMember[],
	lineStart: number,
	lineEnd: number,
): readonly CanonicalEntityMember[] =>
	members.map((member) =>
		member.line !== undefined && (member.line < lineStart || member.line > lineEnd)
			? { ...member, line: lineStart, origin: { line: lineStart } }
			: member,
	);

/**
 * The direct transformation: source text -> the entity's normal form (§2.6). With a
 * `name` the declaration that carries it is normalized; without one, the first
 * entity-like declaration of the file. `options.occurrence` (0-based among the
 * matching declarations) or `options.lineStart` (0-based place, outranks the
 * count) selects WHICH occurrence a file with the same name declared twice; with
 * no option the first match stands. When the text holds no entity, `canonical`
 * is `null` and the reason is in `diagnostics`. The relations of the piece come
 * from the SAME call (§2.3 step 2): the `declare` relations of the declaration's
 * own heritage clause.
 */
export function entityToCanonicalShape(
	sourceText: string,
	name?: string,
	fileName?: string,
	options?: {
		/**
		 * WHICH declaration occurrence to normalize when one file declares the name
		 * several times: 0-based among the entities that carry `name`, in source
		 * order. `undefined` or omitted keeps the first-match default, so old callers
		 * are untouched.
		 */
		readonly occurrence?: number | undefined;
		/**
		 * The 0-based declaration start line as the caller's declaration walker read
		 * it (`NamedDeclaration.lineStart` minus 1). A line pin selects the matching
		 * declaration by place and outranks `occurrence`; it is how a runner with the
		 * declaration in hand says "THIS one", not "the nth".
		 */
		readonly lineStart?: number | undefined;
	},
): NormalizeResult<CanonicalEntityShape | null> & { readonly relations: readonly Relation[] } {
	const ts = loadParser();
	const scriptKind = fileName !== undefined && fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
	const sourceFile = ts.createSourceFile(fileName ?? "entity-probe.ts", sourceText, ts.ScriptTarget.Latest, true, scriptKind);

	const node = findEntity(ts, sourceFile, name, options?.occurrence, options?.lineStart);
	if (node === null) {
		return {
			canonical: null,
			relations: [],
			diagnostics: ["no entity found in the given text"],
			meta: { fileName: fileName ?? null },
		};
	}

	const entityName = declaredNameOf(ts, node);
	// WHO answers by the KIND of the body: a type alias whose body is not a type
	// literal and not a reference to a declared type has NO members (a string union
	// would pull in the primitive's prototype); the checker answers only for an
	// alias whose body is a reference — that is the `extends` chain it unfolds. The
	// caller's file carries the base declarations a per-declaration text does not:
	// when the text itself is the file (`node` sits in `sourceFile`), the chain is
	// handed to the checker so its unfolded list can be rebuilt in the file's own
	// order — otherwise the checker runs on its own and the syntax reading the
	// declaration's own members.
	const lineStart = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;
	const lineEnd = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line;
	const rawMembers: readonly CanonicalEntityMember[] = ts.isEnumDeclaration(node)
		? syntaxMembersOf(ts, sourceFile, node)
		: ts.isTypeAliasDeclaration(node) && isMemberlessAliasBody(ts, node.type)
			? []
			: checkerMembersOf(ts, sourceText, fileName ?? "entity-probe.ts", node, { file: sourceFile, entityName }, {
					occurrence: options?.occurrence,
					// The checker's parse of the SAME text reproduces the same lines,
					// so the selected node's own start line pins it exactly there.
					startLine: lineStart,
				}) ?? syntaxMembersOf(ts, sourceFile, node);
	const members = clampMemberPlaces(rawMembers, lineStart, lineEnd);
	// The base names of the heritage clauses, written as the source wrote them. Only
	// class and interface declarations carry heritage clauses.
	const heritageExtends: string[] = [];
	const heritageImplements: string[] = [];
	if (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) {
		for (const clause of node.heritageClauses ?? []) {
			for (const base of clause.types) {
				const text = base.getText();
				if (clause.token === ts.SyntaxKind.ExtendsKeyword) heritageExtends.push(text);
				else if (clause.token === ts.SyntaxKind.ImplementsKeyword) heritageImplements.push(text);
			}
		}
	}

	const nameNode = (node as TypeScript.NamedDeclaration).name;
	const entityNameOrigin: OriginSpan = nameNode === undefined ? { line: lineStart } : spanOfNode(sourceFile, nameNode);
	const canonical: CanonicalEntityShape = {
		name: entityName,
		kind: kindOfEntity(ts, node),
		members,
		extends: heritageExtends,
		implements: heritageImplements,
		lineStart,
		lineEnd,
		origin: entityNameOrigin,
	};

	return {
		canonical,
		relations: [...heritageRelationsOf(ts, sourceFile, entityName, node), ...stateRelationsOf(ts, sourceFile, entityName, node)],
		diagnostics: [],
		meta: { fileName: fileName ?? null },
	};
}
