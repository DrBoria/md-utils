// packages/utils/normalize/ast/ts-canonical-ir.ts (stateless, 0 dependencies on ESLint/DB)
//
// The normal form of a function body (the unified document, §2.5): two canonicalization steps.
//
// A `RETURN` in the normal form is an EXIT (a path that returns a value), not the word
// "return": a return whose value is a selection has as many exits as the selection has
// leaves. The written form (how many words "return" are WRITTEN, how many ternaries /
// ifs / switches are written) is a different question — the layer-1 counters `written`
// beside the node tree; only the FA YAML rules ask it.
//
// Equivalence — three rules, all three required (§2.5, Example 2 "The equivalence step is
// three rules"): the same thing becomes ONE node, the meaning never changes.
//   1. a conditional ASSIGNMENT: `c ? a : b` and `if (c) x = a; else x = b;` -> one `Select`;
//   2. a conditional RETURN (equivalence rule 2, §2.5 K2/K3): `return c ? a : b;` and
//      `if (c) { return a; } else { return b; }` -> one `Return` whose value is a nested
//      `Select`; an exhaustive if/else-if chain in which every leaf returns one expression
//      folds into ONE `Return` with a nested `Select` value. A chain WITHOUT a final `else`
//      stays a `Branch{if}` — it does not always return. And the trailing `break;` of a
//      `switch` clause is the switch syntax, not a step: the normal form keeps no `CONTROL`
//      node for it. A `switch (true)` in which every clause (the `default`
//      included) assigns one and the same name IS the choice — ONE `Assign`
//      with a nested `Select` (§2.5 K13, next to the if-chain K14); a `switch`
//      WITHOUT a `default`, or a clause that is not one assignment, stays
//      `BRANCH{switch}`.
//   3. a single-use variable (`let t = …; f(t)`, read once, never re-assigned) is
//      substituted at its read; `x + (-y)` -> `x - y`.
// Also under equivalence: `while (c)` and `for (; c;)` -> one `Loop{while}`; literals are
// stored by value.
//
// Proximity — the similar but not the same stays DIFFERENT nodes of one family:
//   - `BRANCH{switch}` against `BRANCH{if}` (switch has fallthrough and break);
//   - `LOOP{for}` against `LOOP{while}`; `do-while` and `for-of` are LOOP subkinds.
// `switch` does NOT turn into `if`: canonicalization does not change the meaning. An arrow
// with `this`/`arguments` is not identified with a function: the `usesThis` /
// `usesArguments` flags carry this distinction.
//
// The module is domain-blind: not a single product name, no ESLint/DB imports. The source
// kind is taken from the parser's vocabulary (`ts.SyntaxKind`) through the parser itself;
// there is no own list of node kinds here (§2.6). Denormalization (IR -> source) is
// a separate task; here only the direct "source -> IR" transformation.

import type * as TypeScript from "typescript";

import type { NormalizeResult, Relation } from "../types";
import { loadRuntimeModule } from "../runtime";

// --- parser: lazy loading from the caller's installation -------------------------------
//
// This is what the only module of the package that reaches TypeScript
// (`fs/imports.ts`) does: a caller never asking for the normal form does not
// load the parser. Types come from `import type`, values from the lazily loaded module.

type Parser = typeof TypeScript;

let parser: Parser | null = null;
const loadParser = (): Parser => {
	if (parser === null) parser = loadRuntimeModule<Parser>("typescript");
	return parser;
};

// --- families and subkinds ------------------------------------------------------------------
//
// The proximity families (§2.5): `BRANCH`, `LOOP`, `SELECT` — the three families named
// in the document (`BRANCH{switch}` against `BRANCH{if}`, `LOOP{for}` against
// `LOOP{while}`). The other nodes' family equals the node's own name. This is
// IR grouping, not an inventory of node kinds: the kinds ("as written") live in the
// original; there is not a single kind list here (§2.6, §1.3).

export type IrFamily =
	| "BRANCH"
	| "LOOP"
	| "SELECT"
	| "SEQ"
	| "ASSIGN"
	| "RETURN"
	| "CALL"
	| "VAR"
	| "BIN"
	| "UNARY"
	| "UPDATE"
	| "IDENT"
	| "LITERAL"
	| "ARRAY"
	| "OBJECT"
	| "ELEMENT"
	| "TEMPLATE"
	| "SPREAD"
	| "CONTROL"
	| "EXPR";

/** A subkind inside the BRANCH/LOOP family — proximity, not equivalence. */
export type IrSubkind = "if" | "switch" | "while" | "for" | "do-while" | "for-of";

/**
 * The back-reference to the original node: the span of its WRITTEN text — line and
 * column of both ends (0-based, like TypeScript's; the end is exclusive). The span
 * is what the observation's `Place` carries and what the report paints: the report
 * never looks for the word in the line itself.
 */
export interface IrOrigin {
	readonly line: number;
	readonly column: number;
	readonly lineEnd: number;
	readonly columnEnd: number;
}

interface NodeBase {
	readonly origin: IrOrigin;
}

// --- expressions ----------------------------------------------------------------------------

export interface Ident extends NodeBase {
	readonly type: "Ident";
	readonly family: "IDENT";
	readonly name: string;
}

/** A literal is stored by value; `raw` preserves how it was written (layer 1).
 * BigInt literals store their value as a decimal STRING: a `bigint` cannot survive
 * `JSON.stringify` of the canonical form (`formHash` serializes it). */
export interface Literal extends NodeBase {
	readonly type: "Literal";
	readonly family: "LITERAL";
	readonly value: string | number | boolean | null;
	readonly raw: string;
}

export interface Bin extends NodeBase {
	readonly type: "Bin";
	readonly family: "BIN";
	readonly op: string;
	readonly left: IrExpression;
	readonly right: IrExpression;
}

export interface Unary extends NodeBase {
	readonly type: "Unary";
	readonly family: "UNARY";
	readonly op: string;
	readonly operand: IrExpression;
}

/** A prefix/postfix increment/decrement: `++i`, `i--`. */
export interface Update extends NodeBase {
	readonly type: "Update";
	readonly family: "UPDATE";
	readonly op: string;
	readonly prefix: boolean;
	readonly operand: IrExpression;
}

/** `c ? a : b` and `if (c) x = a; else x = b;` are one node (equivalence). */
export interface Select extends NodeBase {
	readonly type: "Select";
	readonly family: "SELECT";
	readonly when: IrExpression;
	readonly then: IrExpression;
	readonly otherwise: IrExpression | null;
}

/** One leaf of a written callee (`Object.keys(require(p)).sort`): a called name
 *  (`target`) or an identifier position inside the callee (`identifier`), each
 *  with the span where it was written. */
export interface CalleeLeafIr {
	readonly kind: "target" | "identifier";
	readonly name: string;
	readonly origin: IrOrigin;
}

export interface Call extends NodeBase {
	readonly type: "Call";
	readonly family: "CALL";
	readonly callee: string;
	/** Where the callee's leaves were written — the words the projection counts
	 *  (the callee chain may hold more than one called name). */
	readonly calleeLeaves?: readonly CalleeLeafIr[];
	readonly args: readonly IrExpression[];
}

export interface ArrayLit extends NodeBase {
	readonly type: "ArrayLit";
	readonly family: "ARRAY";
	readonly elements: readonly IrExpression[];
}

export interface ObjectMemberIr {
	readonly name: string | null; // null — a spread member (`...a`)
	readonly value: IrExpression;
}

export interface ObjectLit extends NodeBase {
	readonly type: "ObjectLit";
	readonly family: "OBJECT";
	readonly members: readonly ObjectMemberIr[];
}

export interface ElementAccess extends NodeBase {
	readonly type: "ElementAccess";
	readonly family: "ELEMENT";
	readonly object: IrExpression;
	readonly index: IrExpression;
}

export interface Template extends NodeBase {
	readonly type: "Template";
	readonly family: "TEMPLATE";
	readonly head: string;
	readonly spans: readonly { readonly text: string; readonly expression: IrExpression }[];
}

/** ...spread in arguments / array elements. */
export interface Spread extends NodeBase {
	readonly type: "Spread";
	readonly family: "SPREAD";
	readonly expression: IrExpression;
}

/**
 * The IR node of one expression. `Assign` is here because in TS an assignment is
 * also an expression (`x = y` returns a value) and it occurs in expressions as
 * part of binary chains; `binaryExpression` builds it for assign-tokens.
 */
export type IrExpression =
	| Ident
	| Literal
	| Bin
	| Unary
	| Update
	| Select
	| Call
	| ArrayLit
	| ObjectLit
	| ElementAccess
	| Template
	| Spread
	| Assign;

// --- operators -------------------------------------------------------------------------------

export interface VarDecl extends NodeBase {
	readonly type: "VarDecl";
	readonly family: "VAR";
	readonly name: string;
	/** The span of the `const`/`let`/`var` keyword that opens the declaration
	 *  (the `varKeyword` view is about that word, never the bound name). */
	readonly keywordOrigin?: IrOrigin;
	readonly init: IrExpression | null;
}

export interface Assign extends NodeBase {
	readonly type: "Assign";
	readonly family: "ASSIGN";
	readonly target: string;
	readonly op: string;
	readonly value: IrExpression;
}

export interface Return extends NodeBase {
	readonly type: "Return";
	readonly family: "RETURN";
	readonly value: IrExpression | null;
}

export interface CaseIr {
	/** The case condition; `null` — the `default` branch. */
	readonly when: IrExpression | null;
	readonly body: readonly IrStatement[];
}

export interface Branch extends NodeBase {
	readonly type: "Branch";
	readonly family: "BRANCH";
	readonly subkind: "if" | "switch";
	/** For `switch` — the `switch (x)` expression; for `if` — the condition. */
	readonly value: IrExpression | null;
	readonly cases: readonly CaseIr[];
}

export interface Loop extends NodeBase {
	readonly type: "Loop";
	readonly family: "LOOP";
	readonly subkind: "while" | "for" | "do-while" | "for-of";
	readonly cond: IrExpression | null;
	readonly init: readonly IrStatement[] | null;
	readonly step: readonly IrStatement[] | null;
	readonly body: readonly IrStatement[];
}

export interface Seq extends NodeBase {
	readonly type: "Seq";
	readonly family: "SEQ";
	readonly statements: readonly IrStatement[];
}

export interface ExpressionStatement extends NodeBase {
	readonly type: "ExpressionStatement";
	readonly family: "EXPR";
	readonly expression: IrExpression;
}

export interface BreakIr extends NodeBase {
	readonly type: "Break";
	readonly family: "CONTROL";
}

export interface ContinueIr extends NodeBase {
	readonly type: "Continue";
	readonly family: "CONTROL";
}

export interface ThrowIr extends NodeBase {
	readonly type: "Throw";
	readonly family: "CONTROL";
	readonly value: IrExpression;
}

/** The IR node of one operator. `Call` and `Update` are here because an instruction-expression (`foo();`, `i++;`) —
 *  a way to write a call/update; its value is not read, so the `ExpressionStatement`-wrapper is removed
 *  and such a node enters the operator list directly (§2.5, section 8a). */
export type IrStatement =
	| VarDecl
	| Assign
	| Return
	| Branch
	| Loop
	| Seq
	| ExpressionStatement
	| BreakIr
	| ContinueIr
	| ThrowIr
	| Call
	| Update;

export type IrNode = IrExpression | IrStatement;

// --- signature ---------------------------------------------------------------------------------

export interface ParameterIr {
	readonly name: string;
	/** The `: type` annotation text, if written; otherwise `null`. */
	readonly type: string | null;
	/** The default value as written; otherwise `null`. */
	readonly initializer: string | null;
	readonly rest: boolean;
	/** Where the parameter was written (0-based); `null` when the parser has no position. */
	readonly origin: IrOrigin | null;
	/** Where the `: type` annotation was written (0-based); `null` when no type was written. */
	readonly typeOrigin: IrOrigin | null;
}

export interface SignatureIr {
	readonly name: string;
	/** Where the declared name was written (0-based): the place of the
	 *  `declaredName` observation (§5.0). */
	readonly nameOrigin: IrOrigin;
	readonly parameters: readonly ParameterIr[];
	/** The return-type annotation text; otherwise `null`. */
	readonly returnType: string | null;
	/** Where the return-type annotation was written (0-based); `null` when no
	 *  annotation was written. */
	readonly returnTypeOrigin: IrOrigin | null;
	/** `this` occurs in the function body. */
	readonly usesThis: boolean;
	/** `arguments` occurs in the function body. */
	readonly usesArguments: boolean;
}

// --- derived lists --------------------------------------------------------------------------

export interface CallIr {
	readonly name: string;
	readonly origin: IrOrigin;
}

export interface ReturnIr {
	readonly origin: IrOrigin;
	readonly value: IrExpression | null;
	/** Exits: 1 for a plain value, the number of selection leaves for a returned selection. */
	readonly exits: number;
}

export interface AssignIr {
	readonly target: string;
	readonly op: string;
	readonly origin: IrOrigin;
}

export interface BranchIr {
	readonly subkind: "if" | "switch";
	readonly origin: IrOrigin;
}

// --- the function's normal form ----------------------------------------------------------------------

/**
 * The layer-1 (written-form) counters of one function — how the body was WRITTEN, not how
 * the normal form looks (§2.5, Example 5): the word `return`, the ternaries, the `if`s and
 * the `switch`es as syntax nodes of the original tree. They ride beside the node tree and
 * are NOT part of it; only the FA YAML rules ask them (the written form is a record, not
 * behaviour).
 */
/**
 * One name the function declares or receives (§5, «Шаг 2», the `signature` row):
 * a parameter, a body binding (`const`/`let`/`var`) or a nested function
 * declaration. The name is READ from the declaration — not listed (§2.6).
 * A destructuring pattern contributes its LOCAL bindings only: `const { a, b: c,
 * ...rest }` yields `a`, `c`, `rest` (the key `b` is a property, not a name);
 * array patterns likewise. Each binding knows where it was written (`origin`,
 * 0-based like TypeScript's). A binding whose pattern destructured carries
 * `destructured: true` so the signature rules can group it under
 * `destructuringName`.
 */
export type DeclaredNameKind = "param" | "var" | "function";

export interface DeclaredNameIr {
	readonly kind: DeclaredNameKind;
	readonly name: string;
	/** Where the name was written (0-based, like TypeScript's). */
	readonly origin: IrOrigin;
	/** True when the name came out of a destructuring pattern. */
	readonly destructured: boolean;
}

export interface WrittenIr {
	readonly returns: number;
	readonly ternaries: number;
	readonly ifs: number;
	readonly switches: number;
}

export interface CanonicalFunctionIR {
	readonly signature: SignatureIr;
	/** The function body as a sequence of IR nodes. */
	readonly nodes: readonly IrStatement[];
	readonly calls: readonly CallIr[];
	/** The EXITs of the body: one entry per return site; `exits` counts the selection leaves. */
	readonly returns: readonly ReturnIr[];
	readonly branches: readonly BranchIr[];
	readonly assignments: readonly AssignIr[];
	/** Every name the function declares or receives, each with its `origin` (§5, «Шаг 2»). */
	readonly names: readonly DeclaredNameIr[];
	/** The layer-1 written-form counters, computed in the same pass over the original AST. */
	readonly written: WrittenIr;
}

// --- canonicalization: rules (§2.5) ---------------------------------------------------------

/** The token is an assignment: a range from the parser's vocabulary, not a string list. */
const isAssignToken = (ts: Parser, kind: TypeScript.SyntaxKind): boolean =>
	kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;

/**
 * An IR node -> an IR operator. Instructions whose value nobody reads (x = a,
 * f(), i++) are returned as an IrStatement node; valued expressions — null (the
 * ExpressionStatement wrapper stays outside). (§2.5, section 8a.)
 */
const asStatementIr = (ir: IrExpression): IrStatement | null => {
	if (ir.type === "Assign" || ir.type === "Call" || ir.type === "Update") return ir;
	return null;
};

/** Remove one block wrapper: `{ x = a; }` -> `x = a;` (a case body and block branches). */
const unwrapBlock = (ts: Parser, stmt: TypeScript.Statement): TypeScript.Statement =>
	ts.isBlock(stmt) && stmt.statements.length === 1 ? stmt.statements[0] : stmt;

/** The target of a simple assignment (`x = …`, including inside a one-line block), otherwise null. */
const singleAssignTargetOf = (ts: Parser, stmt: TypeScript.Statement | undefined): string | null => {
	if (stmt === undefined) return null;
	const inner = unwrapBlock(ts, stmt);
	if (!ts.isExpressionStatement(inner)) return null;
	const expr = inner.expression;
	if (!ts.isBinaryExpression(expr) || !isAssignToken(ts, expr.operatorToken.kind)) return null;
	return ts.isIdentifier(expr.left) ? expr.left.text : null;
};

/** The right-hand part of a simple assignment (`x = <here>`), otherwise null. */
const singleAssignRightOf = (ts: Parser, stmt: TypeScript.Statement | undefined): TypeScript.Expression | null => {
	if (stmt === undefined) return null;
	const inner = unwrapBlock(ts, stmt);
	if (!ts.isExpressionStatement(inner)) return null;
	const expr = inner.expression;
	if (!ts.isBinaryExpression(expr) || !isAssignToken(ts, expr.operatorToken.kind)) return null;
	return expr.right;
};

/** The name of the owning function: a declaration has its own; a `const f = (…)` gets it from the declaration. */
const nameOfFunction = (fn: TypeScript.FunctionLike): string => {
	const ts = loadParser();
	if (ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) return fn.name?.text ?? "";
	if (ts.isMethodDeclaration(fn)) return fn.name.getText();
	if (ts.isArrowFunction(fn)) {
		const parent = fn.parent;
		if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
	}
	return "";
};

/** The node that WRITES the function's name: the declaration's own name, or — for
 *  `const f = (…) => …` — the binding identifier of the declaration (the name
 *  `nameOfFunction` reads). The whole function is the fallback for an anonymous one. */
const nameNodeOf = (fn: TypeScript.FunctionLike): TypeScript.Node => {
	const ts = loadParser();
	if (ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) return fn.name ?? fn;
	if (ts.isMethodDeclaration(fn)) return fn.name;
	if (ts.isArrowFunction(fn)) {
		const parent = fn.parent;
		if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name;
	}
	return fn;
};

/** The span of a node's written text: both ends, 0-based, the end exclusive. */
const originSpanOf = (file: TypeScript.SourceFile, node: TypeScript.Node): IrOrigin => {
	const start = file.getLineAndCharacterOfPosition(node.getStart(file));
	const end = file.getLineAndCharacterOfPosition(node.getEnd());
	return { line: start.line, column: start.character, lineEnd: end.line, columnEnd: end.character };
};

const parameterIrOf = (param: TypeScript.ParameterDeclaration): ParameterIr => {
	const file = param.getSourceFile();
	const originOf = (node: TypeScript.Node | undefined): IrOrigin | null => {
		if (node === undefined) return null;
		return originSpanOf(file, node);
	};

	return {
		name: param.name.getText(),
		type: param.type?.getText() ?? null,
		initializer: param.initializer?.getText() ?? null,
		rest: param.dotDotDotToken !== undefined,
		origin: originOf(param),
		typeOrigin: param.type !== undefined ? originOf(param.type) : null,
	};
};

const isFunctionLike = (node: TypeScript.Node): node is TypeScript.FunctionLikeDeclaration => {
	const ts = loadParser();
	return (
		ts.isFunctionDeclaration(node) ||
		ts.isFunctionExpression(node) ||
		ts.isArrowFunction(node) ||
		ts.isMethodDeclaration(node)
	);
};

/** The type of functions with a body (FunctionLike does not fit: it is about signatures without a body). */
type FunctionNode = TypeScript.FunctionDeclaration | TypeScript.FunctionExpression | TypeScript.ArrowFunction | TypeScript.MethodDeclaration;

/**
 * A callee is written as a path of names (`Math.round`, `obj.method`, `fetch`) and it
 * counts as a relation target when its root is not one of the body's own names: the codec
 * does not hold a list of module or global names (§1.3: no lists in code), so the root
 * name is compared against the names the body declares itself (parameters, `let`/`const`
 * declarations, nested functions, type parameters).
 */
const isModuleSymbolPath = (name: string): boolean => {
	// Split on the dot: a path is safe when EVERY segment is an identifier
	// (letters, digits, `_`, `$`, not starting with a digit). Segment-wise
	// checks keep each pattern linear — the whole-path pattern is not.
	const segments = name.split(".");
	if (segments.length === 0) return false;
	return segments.every((segment) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(segment));
};

/**
 * The names the function declares or receives itself: its parameters, its body's
 * `let`/`const`/`var` declarations and the names of nested functions. They are private to
 * the body, so a call of one of them is not a relation (§2.6: a local read «remains in the
 * normal form of the body»). The names are READ from the declarations — not listed.
 */
const privateNamesOf = (ts: Parser, fn: FunctionNode): ReadonlySet<string> => {
	const names = new Set<string>(
		fn.parameters.map((param) => (ts.isIdentifier(param.name) ? param.name.text : param.name.getText()))
	);
	const visit = (node: TypeScript.Node): void => {
		if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) names.add(node.name.text);
		if (ts.isParameter(node) && ts.isIdentifier(node.name)) names.add(node.name.text);
		if (ts.isFunctionDeclaration(node) && node.name !== undefined) names.add(node.name.text);
		node.forEachChild(visit);
	};
	const body = bodyOf(fn);
	if (body !== null) visit(body);

	return names;
};

/**
 * The local bindings one binding pattern contributes (§5, «Шаг 2»: a
 * destructuring pattern gives its LOCAL names — `{ a, b: c, ...rest }` → `a`,
 * `c`, `rest`; the key `b` is a property, not a name — an array pattern
 * likewise). Every binding it yields carries `destructured: true`.
 */
const localBindingsOf = (
	ts: Parser,
	name: TypeScript.BindingName,
	kind: DeclaredNameKind,
	originOf: (node: TypeScript.Node) => IrOrigin,
	out: DeclaredNameIr[],
): void => {
	const push = (local: TypeScript.Identifier): void => {
		out.push({ kind, name: local.text, origin: originOf(local), destructured: true });
	};
	if (ts.isObjectBindingPattern(name)) {
		for (const element of name.elements) {
			// A plain element's binding is the value, whether a key was renamed
			// (`b: c` → `c`, the key is a property, not a name) or not (`a` → `a`)
			// and whether it is a rest element (`...rest`) or not: the local is
			// `element.name` in all three spellings.
			if (ts.isIdentifier(element.name)) push(element.name);
		}
		return;
	}
	if (ts.isArrayBindingPattern(name)) {
		for (const element of name.elements) {
			if (element === undefined || ts.isOmittedExpression(element)) continue;
			// an array element is one binding (a plain identifier or a binding
			// element); a `...rest` is a shorthand whose local is `element.name`.
			if (ts.isBindingElement(element)) {
				if (ts.isIdentifier(element.name)) push(element.name);
				continue;
			}
			if (ts.isIdentifier(element)) push(element);
		}
	}
};

/**
 * Every name the function declares or receives (§5, «Шаг 2», the `signature`
 * row): parameters, the body's `const`/`let`/`var` bindings and the functions
 * declared inside — each with its origin (0-based, like TypeScript's). The
 * names are READ from the declarations, not listed: a destructuring parameter or
 * binding contributes its LOCAL bindings, each flagged `destructured: true`, so
 * the `destructuringName` rule has its own elements. A nested function contributes
 * its own name and its parameters and its body is descended into. Document order.
 */
const declaredNamesOf = (ts: Parser, fn: FunctionNode): readonly DeclaredNameIr[] => {
	const out: DeclaredNameIr[] = [];
	const originOf = (node: TypeScript.Node): IrOrigin => originSpanOf(fn.getSourceFile(), node);
	const paramOf = (param: TypeScript.ParameterDeclaration): void => {
		if (ts.isIdentifier(param.name)) {
			out.push({ kind: "param", name: param.name.text, origin: originOf(param.name), destructured: false });
			return;
		}
		localBindingsOf(ts, param.name, "param", originOf, out);
	};

	for (const param of fn.parameters) paramOf(param);

	const body = bodyOf(fn);
	if (body !== null) {
		const visit = (node: TypeScript.Node): void => {
			if (ts.isVariableDeclaration(node)) {
				if (ts.isIdentifier(node.name)) {
					out.push({ kind: "var", name: node.name.text, origin: originOf(node.name), destructured: false });
				} else {
					localBindingsOf(ts, node.name, "var", originOf, out);
				}
				node.forEachChild(visit);
				return;
			}
			if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
				out.push({ kind: "function", name: node.name.text, origin: originOf(node.name), destructured: false });
				if (node.body !== null) {
					for (const param of node.parameters) paramOf(param);
					(node.body as TypeScript.Block).forEachChild(visit);
				}
				return;
			}
			node.forEachChild(visit);
		};
		body.forEachChild(visit);
	}

	return out;
};

/**
 * The named (or first) function of the file: top-level declarations first, then a
 * walk. One file can declare the same name twice, so every matching function is
 * collected in source order and `options.occurrence` / `options.lineStart` pick
 * WHICH one the codec normalizes — the same occurrence rule as the entity codec;
 * no option keeps the first-match default.
 */
const findFunction = (
	file: TypeScript.SourceFile,
	wantedName?: string,
	selection?: { readonly occurrence?: number | undefined; readonly lineStart?: number | undefined },
): FunctionNode | null => {
	const ts = loadParser();
	const matches = (fn: TypeScript.FunctionLike): boolean => wantedName === undefined || nameOfFunction(fn) === wantedName;
	const pick = (matching: FunctionNode[]): FunctionNode | null => {
		if (selection?.lineStart !== undefined) {
			return (
				matching.find(
					(candidate) =>
						file.getLineAndCharacterOfPosition(candidate.getStart(file)).line === selection.lineStart,
				) ?? null
			);
		}
		const index = selection?.occurrence ?? 0;
		return matching[index] ?? null;
	};
	// The select-by-occurrence branch comes FIRST: the top-level early-return below
	// would hand the first top-level match and never see the occurrence the caller
	// asked for. A name plus a selection collects every function that carries the
	// name (source order, top level included) and selects by index or line.
	if (wantedName !== undefined && selection !== undefined) {
		const matching: FunctionNode[] = [];
		const visit = (node: TypeScript.Node): void => {
			if (isFunctionLike(node) && matches(node)) {
				matching.push(node as FunctionNode);
				return;
			}
			node.forEachChild(visit);
		};
		file.forEachChild(visit);
		return pick(matching);
	}
	for (const stmt of file.statements) {
		if (ts.isFunctionDeclaration(stmt) && matches(stmt)) return stmt;
		if (ts.isVariableStatement(stmt)) {
			for (const decl of stmt.declarationList.declarations) {
				if (decl.initializer !== undefined && isFunctionLike(decl.initializer) && matches(decl.initializer)) {
					return decl.initializer;
				}
			}
		}
	}
	if (wantedName !== undefined) {
		let named: FunctionNode | null = null;
		const findNamed = (node: TypeScript.Node): void => {
			if (named !== null) return;
			if (isFunctionLike(node) && matches(node)) {
				named = node as FunctionNode;
				return;
			}
			node.forEachChild(findNamed);
		};
		file.forEachChild(findNamed);
		if (named !== null) return named;
	}
	let found: TypeScript.FunctionLike | null = null;
	const visit = (node: TypeScript.Node): void => {
		if (found !== null) return;
		if (isFunctionLike(node)) {
			found = node;
			return;
		}
		node.forEachChild(visit);
	};
	file.forEachChild(visit);
	return found;
};

/** The function body: a block or an expression (an arrow without `{}`). */
const bodyOf = (fn: FunctionNode): TypeScript.Block | TypeScript.Expression | null => {
	const ts = loadParser();
	const body = fn.body as TypeScript.Block | TypeScript.Expression | undefined;
	if (body === undefined) return null;
	if (ts.isBlock(body)) return body;
	return body as TypeScript.Expression;
};

// --- building the IR ------------------------------------------------------------------------------

/**
 * The building context of one function body. Two passes:
 * 1. `collectProduces` — the single-use variables and their produced value
 *    (an initializer-ternary or `if/else` assigning one name);
 * 2. the main build: a read of a single-use variable is substituted by its
 *    value (§2.5, equivalence), and its declaration/production disappear from the list
 *    — the normal form keeps only the read site.
 */
class IrBuilder {
	private readonly ts: Parser;
	private readonly sourceFile: TypeScript.SourceFile;
	private readonly body: TypeScript.Block | TypeScript.Expression;
	private readonly parameters: ReadonlySet<string>;
	private readonly productions = new Map<string, IrExpression>();
	private readonly calls: CallIr[] = [];
	private readonly returns: ReturnIr[] = [];
	private readonly branches: BranchIr[] = [];
	private readonly assignments: AssignIr[] = [];
	private readonly written = { returns: 0, ternaries: 0, ifs: 0, switches: 0 };

	constructor(
		ts: Parser,
		sourceFile: TypeScript.SourceFile,
		body: TypeScript.Block | TypeScript.Expression,
		parameters: ReadonlySet<string>
	) {
		this.ts = ts;
		this.sourceFile = sourceFile;
		this.body = body;
		this.parameters = parameters;
		this.collectProduces(body);
	}

	get derived(): {
		calls: readonly CallIr[];
		returns: readonly ReturnIr[];
		branches: readonly BranchIr[];
		assignments: readonly AssignIr[];
		written: WrittenIr;
	} {
		return {
			calls: this.calls,
			returns: this.returns,
			branches: this.branches,
			assignments: this.assignments,
			written: this.written,
		};
	}

	/** The body -> a sequence of IR operators. */
	build(body: TypeScript.Block | TypeScript.Expression): IrStatement[] {
		if (this.ts.isBlock(body)) return this.statements(body.statements);
		return this.expressionAsStatements(body);
	}

	/**
	 * An arrow body without braces is an implicit return of its expression:
	 * `RETURN` is the exit path of a value (§2.5), so the normal form carries
	 * the same `Return` node a written `return <expr>;` produces.
	 */
	buildExpressionBody(expr: TypeScript.Expression): IrStatement[] {
		const value = this.expression(expr);
		const origin = this.originOf(expr);
		const exits = value.type === "Select" ? this.countSelectionLeaves(value) : 1;
		this.returns.push({ origin, value, exits });
		return [{ type: "Return", family: "RETURN", origin, value }];
	}

	/**
	 * An expression -> an IR operator list (an arrow body without `{}`, a loop branch or an `if`
	 * branch of one statement-expression). Parentheses are removed; if nobody reads the expression's
	 * value (`x = a`, `f()`,
	 * `i++`, `await …`), the `ExpressionStatement` wrapper is removed and the unwrapped node itself
	 * enters the list (§2.5, section 8a). If the value is part of syntax — the sequence `a(), b()`,
	 * an arrow, or `this` at the value site — the wrapper stays: this is a value, not an instruction.
	 */
	private expressionAsStatements(expr: TypeScript.Expression): IrStatement[] {
		const ts = this.ts;
		let current = expr;
		while (ts.isParenthesizedExpression(current)) current = current.expression;

		const ir = this.expression(current);
		return [asStatementIr(ir) ?? { type: "ExpressionStatement", family: "EXPR", origin: this.originOf(expr), expression: ir }];
	}

	/**
	 * The single-use variables (§2.5): declared once, not parameters, read
	 * exactly once and not overwritten outside the production site. The production is one
	 * of two kinds: an initializer at the declaration or an `if/else` pair
	 * assigning the same name. The produced value is substituted into the
	 * single read of the same name.
	 */
	private collectProduces(body: TypeScript.Block | TypeScript.Expression): void {
		const ts = this.ts;
		const declaredOnce = new Map<string, TypeScript.VariableDeclaration>();
		const reads = new Map<string, number>();
		const writes = new Map<string, number>();
		const producers = new Map<string, TypeScript.IfStatement>();

		const isNamePosition = (node: TypeScript.Identifier): boolean => {
			const parent = node.parent;
			if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true;
			if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
			if (ts.isMethodDeclaration(parent) && parent.name === node) return true;
			if (ts.isLabeledStatement(parent) && parent.label === node) return true;
			return false;
		};

		const visit = (node: TypeScript.Node): void => {
			if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
				if (!declaredOnce.has(node.name.text)) declaredOnce.set(node.name.text, node);
			}
			if (ts.isBinaryExpression(node) && isAssignToken(ts, node.operatorToken.kind) && ts.isIdentifier(node.left)) {
				writes.set(node.left.text, (writes.get(node.left.text) ?? 0) + 1);
			}
			if (ts.isIdentifier(node) && !isNamePosition(node)) {
				const parent = node.parent;
				const isDeclaredName = ts.isVariableDeclaration(parent) && parent.name === node;
				const isAssignTarget = ts.isBinaryExpression(parent) && parent.left === node && isAssignToken(ts, parent.operatorToken.kind);
				if (!isDeclaredName && !isAssignTarget) reads.set(node.text, (reads.get(node.text) ?? 0) + 1);
			}
			if (ts.isIfStatement(node)) {
				const target = singleAssignTargetOf(ts, node.thenStatement);
				const elseTarget = node.elseStatement === undefined ? null : singleAssignTargetOf(ts, node.elseStatement);
				if (target !== null && target === elseTarget && !producers.has(target)) {
					producers.set(target, node);
				}
			}
			// nested functions have their own body and their own variables — do not descend
			if (
				node.kind === ts.SyntaxKind.FunctionDeclaration ||
				node.kind === ts.SyntaxKind.FunctionExpression ||
				node.kind === ts.SyntaxKind.ArrowFunction ||
				node.kind === ts.SyntaxKind.MethodDeclaration
			) {
				return;
			}
			node.forEachChild(visit);
		};
		body.forEachChild(visit);

		for (const name of Array.from(declaredOnce.keys())) {
			if (this.parameters.has(name)) continue;
			if ((reads.get(name) ?? 0) !== 1) continue;
			const decl = declaredOnce.get(name);
			if (decl === undefined) continue;
			const writeCount = writes.get(name) ?? 0;
			const initializer = decl.initializer;
			const producer = producers.get(name);
			if (initializer !== undefined && writeCount === 0) {
				// production — the initializer at the declaration
				this.productions.set(name, this.expression(initializer));
				continue;
			}
			if (producer !== undefined && initializer === undefined && writeCount === 2) {
				// production — the `if/else` pair assigning one name
				this.productions.set(name, this.producerSelect(producer));
			}
		}
	}

	/** The block's Statements -> an IR list; single-use variable sites disappear from the list. */
	private statements(list: readonly TypeScript.Statement[]): IrStatement[] {
		const out: IrStatement[] = [];
		for (const stmt of list) {
			const node = this.statement(stmt);
			if (node !== null) out.push(node);
		}
		return out;
	}

	private statement(node: TypeScript.Statement): IrStatement | null {
		const ts = this.ts;
		// the label is not part of the body's meaning; build the inner statement
		if (ts.isLabeledStatement(node)) return this.statement(node.statement);
		if (ts.isEmptyStatement(node)) return null;

		if (ts.isVariableStatement(node)) {
			const nodes: IrStatement[] = [];
			for (const decl of node.declarationList.declarations) {
				const ir = this.varDecl(decl);
				if (ir !== null) nodes.push(ir);
			}
			if (nodes.length === 0) return null;
			if (nodes.length === 1) return nodes[0];
			return { type: "Seq", family: "SEQ", origin: this.originOf(node), statements: nodes };
		}
		if (ts.isIfStatement(node)) return this.ifStatement(node);
		if (ts.isSwitchStatement(node)) return this.switchStatement(node);
		if (ts.isWhileStatement(node)) return this.loopWhile(node);
		if (ts.isDoStatement(node)) return this.loopDo(node);
		if (ts.isForStatement(node)) return this.loopFor(node);
		if (ts.isForOfStatement(node)) return this.loopForOf(node);
		if (ts.isReturnStatement(node)) return this.returnStatement(node);
		if (ts.isBlock(node)) {
			return { type: "Seq", family: "SEQ", origin: this.originOf(node), statements: this.statements(node.statements) };
		}
		if (ts.isBreakStatement(node)) return { type: "Break", family: "CONTROL", origin: this.firstTokenOrigin(node) };
		if (ts.isContinueStatement(node)) return { type: "Continue", family: "CONTROL", origin: this.firstTokenOrigin(node) };
		if (ts.isThrowStatement(node)) {
			return { type: "Throw", family: "CONTROL", origin: this.firstTokenOrigin(node), value: this.expression(node.expression) };
		}
		if (ts.isTryStatement(node)) {
			// The normal form has no try/catch node of its own: the guarded and
			// the handling statements enter the body sequence in source order, so
			// their returns, calls and steps are counted like any other statement.
			const parts: IrStatement[] = [
				...this.statements(node.tryBlock.statements),
				...(node.catchClause === undefined ? [] : this.statements(node.catchClause.block.statements)),
				...(node.finallyBlock === undefined ? [] : this.statements(node.finallyBlock.statements)),
			];
			if (parts.length === 0) return null;
			if (parts.length === 1) return parts[0];
			return { type: "Seq", family: "SEQ", origin: this.originOf(node), statements: parts };
		}
		if (ts.isExpressionStatement(node)) {
			// the instruction-expression (`x = a`, `f()`, `i++`) -> an IrStatement node (§2.5, section 8a)
			const ir = this.expression(node.expression);
			return asStatementIr(ir) ?? { type: "ExpressionStatement", family: "EXPR", origin: this.originOf(node), expression: ir };
		}
		// the rest (nested declarations etc.) — an expression-wrapper with the original text
		return { type: "ExpressionStatement", family: "EXPR", origin: this.originOf(node), expression: this.expression(node) };
	}

	/** `VarDecl`; a single-use variable's site produces no node (its value is substituted at the read). */
	private varDecl(decl: TypeScript.VariableDeclaration): IrStatement | null {
		if (this.ts.isIdentifier(decl.name) && this.productions.has(decl.name.text)) return null;
		const keywordOwner = decl.parent !== undefined && this.ts.isVariableDeclarationList(decl.parent) ? decl.parent : decl;
		return {
			type: "VarDecl",
			family: "VAR",
			// the declared NAME is the word the VAR element is written as
			origin: this.originOf(decl.name),
			// the `const`/`let`/`var` keyword is the word the varKeyword view counts
			keywordOrigin: this.firstTokenOrigin(keywordOwner),
			name: decl.name.getText(),
			init: decl.initializer === undefined ? null : this.expression(decl.initializer),
		};
	}

	/**
	 * `if`:
	 * - both branches assign one name and that name is a single-use variable —
	 *   the production statement disappears (its value is substituted into the read);
	 * - both branches assign one name, but it is NOT a single-use variable —
	 *   `if (c) x = a; else x = b;` becomes `x = c ? a : b` (equivalence rule 1);
	 * - an exhaustive if/else-if chain in which every leaf returns one expression —
	 *   one `Return` whose value is a nested `Select` (equivalence rule 2, §2.5 K2/K3);
	 *   a chain WITHOUT a final `else` stays a `Branch{if}`;
	 * - otherwise — `Branch{if}`.
	 */
	private ifStatement(node: TypeScript.IfStatement): IrStatement | null {
		// The assignable chain of K1 (§2.5): an if-chain whose EVERY leaf assigns one and the
		// same name folds recursively — the else-branch of another if-chain nests one more
		// level — into ONE `Assign` whose value is a nested `Select` (one Select per
		// condition), regardless of how the chain is written. A chain without a final `else`
		// stays a `Branch` (it does not always assign); a chain whose leaves assign different
		// names stays a `Branch` too.
		const chain = this.assignChainSelect(node);
		if (chain !== null) {
			if (this.productions.has(chain.target)) return null;
			const origin = this.firstTokenOrigin(node);
			this.assignments.push({ target: chain.target, op: "=", origin });
			return { type: "Assign", family: "ASSIGN", origin, target: chain.target, op: "=", value: chain.value };
		}

		// A RETURN chain (§2.5 equivalence rule 2): an if/else-if chain where every leaf
		// branch returns one expression and the chain is exhaustive (a final `else`) selects
		// the same value the ternary chain writes — `return c ? a : c2 ? b : c;` and
		// `if (c) { return a; } else if (c2) { return b; } else { return c; }` become ONE
		// `Return` whose value is a nested `Select`. A chain WITHOUT a final `else` stays a
		// `Branch{if}` (it does not always return); a leaf that is not one `return <expr>;`
		// stays a branch too. The conditions and the returned values are built once here —
		// the chain becomes one `SELECT`, never a chain of `Branch` nodes.
		const folded = this.returnChainValue(node);
		if (folded !== null) {
			const origin = this.firstTokenOrigin(node);
			this.returns.push({ origin, value: folded, exits: this.countSelectionLeaves(folded) });
			return { type: "Return", family: "RETURN", origin, value: folded };
		}

		const origin = this.firstTokenOrigin(node);
		const when = this.expression(node.expression);
		const thenBody = this.statement(node.thenStatement);
		const elseBody = node.elseStatement === undefined ? null : this.statement(node.elseStatement);
		const cases: CaseIr[] = [{ when, body: thenBody === null ? [] : [thenBody] }];
		if (elseBody !== null) cases.push({ when: null, body: [elseBody] });
		this.branches.push({ subkind: "if", origin });
		return { type: "Branch", family: "BRANCH", subkind: "if", origin, value: when, cases };
	}

	/**
	 * The assignable chain of K1 (§2.5): an if-chain whose EVERY leaf assigns one and the
	 * same name folds into ONE value — a nested `Select` with one level per condition — no
	 * matter how the chain is written. `if (c) { x = a; } else { x = b; }` is the chain of
	 * one level; `else if (c2) { x = b; } else { x = e; }` nests the next level. The chain
	 * must be exhaustive (a final `else`): without it the chain does not always assign and
	 * stays a `Branch`. Every leaf must assign the SAME name: a chain whose leaves disagree
	 * stays a `Branch` too. Returns the target name and the folded value, or null when the
	 * chain is not an assignable chain.
	 */
	private assignChainSelect(node: TypeScript.IfStatement): { target: string; value: IrExpression } | null {
		const ts = this.ts;
		const thenTarget = singleAssignTargetOf(ts, node.thenStatement);
		const thenRight = singleAssignRightOf(ts, node.thenStatement);
		if (thenTarget === null || thenRight === null) return null;
		const elseStmt = node.elseStatement;
		if (elseStmt === undefined) return null; // no final else — does not always assign
		const when = this.expression(node.expression);
		const then = this.expression(thenRight);
		let otherwise: IrExpression;
		if (ts.isIfStatement(elseStmt)) {
			const nested = this.assignChainSelect(elseStmt);
			if (nested === null || nested.target !== thenTarget) return null;
			otherwise = nested.value;
		} else {
			const elseTarget = singleAssignTargetOf(ts, elseStmt);
			const elseRight = singleAssignRightOf(ts, elseStmt);
			if (elseTarget === null || elseRight === null || elseTarget !== thenTarget) return null;
			otherwise = this.expression(elseRight);
		}
		return {
			target: thenTarget,
			value: { type: "Select", family: "SELECT", origin: this.firstTokenOrigin(node), when, then, otherwise },
		};
	}

	/** Count the leaves of a selection: a plain expression counts as 1, a Select's leaves are summed. */
	private countSelectionLeaves(expr: IrExpression): number {
		if (expr.type !== "Select") return 1;
		const thenLeaves = this.countSelectionLeaves(expr.then);
		const otherwiseLeaves = expr.otherwise === null ? 0 : this.countSelectionLeaves(expr.otherwise);
		return thenLeaves + otherwiseLeaves;
	}

	/** The expression of one `return <expr>;` leaf (a one-statement block is unwrapped), otherwise null. */
	private returnExprOf(stmt: TypeScript.Statement): TypeScript.Expression | null {
		const inner = unwrapBlock(this.ts, stmt);
		if (!this.ts.isReturnStatement(inner) || inner.expression === undefined) return null;
		return inner.expression;
	}

	/**
	 * The value of an exhaustive return chain, or null when the chain is not exhaustive
	 * (no final `else`) or a leaf is not one `return <expr>;`. Each level becomes
	 * `Select{when, then, otherwise}`; the final `else` collapses to the plain expression.
	 */
	private returnChainValue(node: TypeScript.IfStatement): IrExpression | null {
		const ts = this.ts;
		const thenExpr = this.returnExprOf(node.thenStatement);
		if (thenExpr === null) return null;
		const elseStmt = node.elseStatement;
		if (elseStmt === undefined) return null;
		const when = this.expression(node.expression);
		const then = this.expression(thenExpr);
		let otherwise: IrExpression;
		if (ts.isIfStatement(elseStmt)) {
			const nested = this.returnChainValue(elseStmt);
			if (nested === null) return null;
			otherwise = nested;
		} else {
			const leaf = this.returnExprOf(elseStmt);
			if (leaf === null) return null;
			otherwise = this.expression(leaf);
		}
		return { type: "Select", family: "SELECT", origin: this.firstTokenOrigin(node), when, then, otherwise };
	}

	/**
	 * The clauses of one `switch` as IR (equivalence rule "choice of value", §2.5 K13/K14):
	 * each clause body — inner blocks flattened; the trailing `break;` of the clause removed,
	 * because it is the `switch` syntax, not a step of the body. The same list feeds both the
	 * `Select` fold (K13) and the original `Branch` nodes (K8/K11), so a clause is built once.
	 */
	private clauseCases(
		node: TypeScript.SwitchStatement
	): readonly (CaseIr & { isClause: boolean; origin: IrOrigin })[] {
		const ts = this.ts;
		return node.caseBlock.clauses.map(clause => {
			const isClause = ts.isCaseClause(clause);
			const when = isClause ? this.expression((clause as TypeScript.CaseClause).expression) : null;
			const flat: TypeScript.Statement[] = [];
			for (const stmt of clause.statements) {
				if (ts.isBlock(stmt)) flat.push(...stmt.statements);
				else flat.push(stmt);
			}
			let body = this.statements(flat);
			if (body.length > 0 && body[body.length - 1]?.type === "Break") body = body.slice(0, -1);
			return { isClause, when, body, origin: this.firstTokenOrigin(clause) };
		});
	}

	/**
	 * K13 — the choice of value of a `switch (true)`: every clause (the `default` included)
	 * assigns one and the same name and the clause is exactly one assignment statement, so
	 * the clauses ARE the branches of the choice — ONE `Assign` whose value is a nested
	 * `Select` per condition, the `default` value the innermost `otherwise` (equivalence
	 * rule 1, §2.5, next to K14). A `switch` WITHOUT a `default` is not exhaustive — a case
	 * may assign nothing — it stays `BRANCH{switch}` (K11). A clause holding anything else
	 * (a call, a `return`, another target, a nested branch) also stays `BRANCH{switch}`
	 * (K8/K11). The subject `true` is read through the parser's vocabulary (§2.6).
	 */
	private switchSelectValue(node: TypeScript.SwitchStatement): { target: string; value: IrExpression } | null {
		const ts = this.ts;
		if (node.expression.kind !== ts.SyntaxKind.TrueKeyword) return null;
		const clauses = this.clauseCases(node);
		const assignees = new Map<number, IrStatement>();
		let target: string | null = null;
		for (let i = 0; i < clauses.length; i += 1) {
			const clause = clauses[i];
			if (clause === undefined || clause.body.length !== 1) return null;
			const stmt = clause.body[0];
			if (stmt === undefined || stmt.type !== "Assign") return null;
			if (target === null) target = stmt.target;
			else if (target !== stmt.target) return null;
			assignees.set(i, stmt);
		}
		if (target === null) return null;
		// the `default` clause is the one without a condition; it must be present (exhaustive)
		let defaultIndex = -1;
		for (let i = 0; i < clauses.length; i += 1) {
			if (clauses[i]?.isClause === false) defaultIndex = i;
		}
		if (defaultIndex < 0) return null;
		// rebuild the choice in written order: one `Select` per condition, starting from
		// the LAST clause back to the FIRST — the shape of a ternary chain; the `default`
		// clause becomes the innermost value
		let acc: IrExpression | null = null;
		for (let i = clauses.length - 1; i >= 0; i -= 1) {
			const clause = clauses[i];
			const stmt = assignees.get(i);
			if (clause === undefined || stmt === undefined || stmt.type !== "Assign") return null;
			if (i === defaultIndex) {
				acc = stmt.value;
				continue;
			}
			const when = clause.when;
			if (when === null) return null;
			acc = acc === null ? stmt.value : { type: "Select", family: "SELECT", origin: clause.origin, when, then: stmt.value, otherwise: acc };
		}
		if (acc === null) return null;
		return { target, value: acc };
	}

	private switchStatement(node: TypeScript.SwitchStatement): IrStatement {
		const origin = this.firstTokenOrigin(node);
		const folded = this.switchSelectValue(node);
		if (folded !== null) {
			// the choice assigns one name (equivalence rule 1, §2.5 K13): ONE `Assign`
			this.assignments.push({ target: folded.target, op: "=", origin });
			return { type: "Assign", family: "ASSIGN", origin, target: folded.target, op: "=", value: folded.value };
		}
		// proximity (§2.5): not every clause assigns one name — the `switch` stays a
		// `BRANCH{switch}` (K8/K11)
		const value = this.expression(node.expression);
		const cases: CaseIr[] = this.clauseCases(node).map(clause => ({ when: clause.when, body: clause.body }));
		this.branches.push({ subkind: "switch", origin });
		return { type: "Branch", family: "BRANCH", subkind: "switch", origin, value, cases };
	}

	private loopWhile(node: TypeScript.WhileStatement): IrStatement {
		return {
			type: "Loop",
			family: "LOOP",
			subkind: "while",
			origin: this.firstTokenOrigin(node),
			cond: this.expression(node.expression),
			init: null,
			step: null,
			body: this.bodyStatements(node.statement),
		};
	}

	private loopDo(node: TypeScript.DoStatement): IrStatement {
		return {
			type: "Loop",
			family: "LOOP",
			subkind: "do-while",
			origin: this.firstTokenOrigin(node),
			cond: this.expression(node.expression),
			init: null,
			step: null,
			body: this.bodyStatements(node.statement),
		};
	}

	/** `for`; `for (; c;)` without init/step is equivalent to `while (c)` (§2.5) -> Loop{while}. */
	private loopFor(node: TypeScript.ForStatement): IrStatement {
		const hasInit = node.initializer !== undefined;
		const hasStep = node.incrementor !== undefined;
		if (!hasInit && !hasStep) {
			return {
				type: "Loop",
				family: "LOOP",
				subkind: "while",
				origin: this.firstTokenOrigin(node),
				cond: node.condition === undefined ? null : this.expression(node.condition),
				init: null,
				step: null,
				body: this.bodyStatements(node.statement),
			};
		}
		return {
			type: "Loop",
			family: "LOOP",
			subkind: "for",
			origin: this.firstTokenOrigin(node),
			cond: node.condition === undefined ? null : this.expression(node.condition),
			init: hasInit ? this.forParts(node.initializer as TypeScript.Expression) : null,
			step: hasStep ? this.forParts(node.incrementor as TypeScript.Expression) : null,
			body: this.bodyStatements(node.statement),
		};
	}

	private loopForOf(node: TypeScript.ForOfStatement): IrStatement {
		return {
			type: "Loop",
			family: "LOOP",
			subkind: "for-of",
			origin: this.firstTokenOrigin(node),
			cond: null,
			init: this.forParts(node.initializer),
			step: null,
			body: this.bodyStatements(node.statement),
		};
	}

	/** The loop's init/step: declarations become VarDecl, expressions — ExpressionStatement. */
	private forParts(init: TypeScript.Node): IrStatement[] {
		if (this.ts.isVariableDeclarationList(init)) {
			return init.declarations.map(decl => this.varDecl(decl)).filter((ir): ir is IrStatement => ir !== null);
		}
		const ir = this.statement(init as TypeScript.Statement);
		return ir === null ? [] : [ir];
	}

	private bodyStatements(stmt: TypeScript.Statement): IrStatement[] {
		const ir = this.statement(stmt);
		return ir === null ? [] : [ir];
	}

	private returnStatement(node: TypeScript.ReturnStatement): IrStatement {
		const value = node.expression === undefined ? null : this.expression(node.expression);
		const origin = this.firstTokenOrigin(node);
		// exits: 1 for a plain value, the number of selection leaves when the value is a Select.
		const exits = value === null ? 1 : value.type === "Select" ? this.countSelectionLeaves(value) : 1;
		this.returns.push({ origin, value, exits });
		return { type: "Return", family: "RETURN", origin, value };
	}

	// --- expressions ---------------------------------------------------------------------------------

	private expression(node: TypeScript.Node): IrExpression {
		const ts = this.ts;
		// parentheses are removed: `(x)` and `x` are one node
		let current = node;
		while (ts.isParenthesizedExpression(current)) current = current.expression;

		switch (current.kind) {
			case ts.SyntaxKind.Identifier: {
				const name = (current as TypeScript.Identifier).text;
				// substitution of a single-use variable (§2.5): on the read — its value
				const produced = this.productions.get(name);
				if (produced !== undefined) return produced;
				return { type: "Ident", family: "IDENT", origin: this.originOf(current), name };
			}
			case ts.SyntaxKind.NumericLiteral:
			case ts.SyntaxKind.StringLiteral:
			case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
			case ts.SyntaxKind.TrueKeyword:
			case ts.SyntaxKind.FalseKeyword:
			case ts.SyntaxKind.NullKeyword:
			case ts.SyntaxKind.BigIntLiteral:
				return this.literal(current);
			case ts.SyntaxKind.BinaryExpression:
				return this.binaryExpression(current as TypeScript.BinaryExpression);
			case ts.SyntaxKind.PrefixUnaryExpression:
				return {
					type: "Unary",
					family: "UNARY",
					origin: this.firstTokenOrigin(current),
					op: this.ts.tokenToString((current as TypeScript.PrefixUnaryExpression).operator) ?? "?",
					operand: this.expression((current as TypeScript.PrefixUnaryExpression).operand),
				};
			case ts.SyntaxKind.PostfixUnaryExpression:
				return {
					type: "Update",
					family: "UPDATE",
					origin: this.lastTokenOrigin(current),
					op: this.ts.tokenToString((current as TypeScript.PostfixUnaryExpression).operator) ?? "?",
					prefix: false,
					operand: this.expression((current as TypeScript.PostfixUnaryExpression).operand),
				};
			case ts.SyntaxKind.ConditionalExpression:
				return this.selectFromConditional(current as TypeScript.ConditionalExpression);
			case ts.SyntaxKind.CallExpression:
				return this.callExpression(current as TypeScript.CallExpression);
			case ts.SyntaxKind.ArrayLiteralExpression:
				return {
					type: "ArrayLit",
					family: "ARRAY",
					origin: this.originOf(current),
					elements: (current as TypeScript.ArrayLiteralExpression).elements.map(el =>
						ts.isSpreadElement(el)
							? { type: "Spread", family: "SPREAD", origin: this.originOf(el), expression: this.expression(el.expression) }
							: this.expression(el)
					),
				};
			case ts.SyntaxKind.ObjectLiteralExpression:
				return this.objectLiteral(current as TypeScript.ObjectLiteralExpression);
			case ts.SyntaxKind.ElementAccessExpression:
				return {
					type: "ElementAccess",
					family: "ELEMENT",
					origin: this.originOf(current),
					object: this.expression((current as TypeScript.ElementAccessExpression).expression),
					index: this.expression((current as TypeScript.ElementAccessExpression).argumentExpression),
				};
			case ts.SyntaxKind.TemplateExpression:
				return this.template(current as TypeScript.TemplateExpression);
			default:
				return { type: "Ident", family: "IDENT", origin: this.originOf(current), name: current.getText() };
		}
	}

	private literal(node: TypeScript.Node): IrExpression {
		const ts = this.ts;
		const raw = node.getText();
		const origin = this.originOf(node);
		if (ts.isNumericLiteral(node)) return { type: "Literal", family: "LITERAL", origin, value: Number(node.text), raw };
		if (ts.isStringLiteral(node)) return { type: "Literal", family: "LITERAL", origin, value: node.text, raw };
		if (ts.isNoSubstitutionTemplateLiteral(node)) return { type: "Literal", family: "LITERAL", origin, value: node.text, raw };
		if (node.kind === ts.SyntaxKind.TrueKeyword) return { type: "Literal", family: "LITERAL", origin, value: true, raw };
		if (node.kind === ts.SyntaxKind.FalseKeyword) return { type: "Literal", family: "LITERAL", origin, value: false, raw };
		if (node.kind === ts.SyntaxKind.NullKeyword) return { type: "Literal", family: "LITERAL", origin, value: null, raw };
		// TS keeps the trailing `n` in `.text` ("0n", "0x10n", "1_000n" — underscores
		// already stripped by TS): drop the suffix, store a decimal string (JSON-safe).
		if (ts.isBigIntLiteral(node)) return { type: "Literal", family: "LITERAL", origin, value: String(BigInt(node.text.slice(0, -1))), raw };
		return { type: "Literal", family: "LITERAL", origin, value: raw, raw };
	}

	/**
	 * A binary expression. Canonicalization (§2.5): `x + (-y)` -> `x - y` — if one of the
	 * `+` operands is a unary minus, the minus moves onto the operator itself.
	 * An assignment is an Assign node plus an entry in the derived assignments list.
	 */
	private binaryExpression(node: TypeScript.BinaryExpression): IrExpression {
		const ts = this.ts;
		// the written operator is the word a binary/assign element is named by
		const origin = this.originOf(node.operatorToken);

		if (isAssignToken(ts, node.operatorToken.kind)) {
			const target = ts.isIdentifier(node.left) ? node.left.text : node.left.getText();
			const op = ts.tokenToString(node.operatorToken.kind) ?? "?";
			const value = this.expression(node.right);
			this.assignments.push({ target, op, origin });
			return { type: "Assign", family: "ASSIGN", origin, target, op, value };
		}

		const left = this.expression(node.left);
		const right = this.expression(node.right);
		const op = ts.tokenToString(node.operatorToken.kind) ?? "?";

		// `x + (-y)` -> `x - y` and `(-y) + x` -> `x - y` (§2.5, equivalence)
		if (op === "+" && left.type === "Unary" && left.op === "-") {
			return { type: "Bin", family: "BIN", origin, op: "-", left: right, right: left.operand };
		}
		if (op === "+" && right.type === "Unary" && right.op === "-") {
			return { type: "Bin", family: "BIN", origin, op: "-", left, right: right.operand };
		}

		return { type: "Bin", family: "BIN", origin, op, left, right };
	}

	private selectFromConditional(node: TypeScript.ConditionalExpression): Select {
		const origin = this.originOf(node.questionToken);
		return {
			type: "Select",
			family: "SELECT",
			origin,
			when: this.expression(node.condition),
			then: this.expression(node.whenTrue),
			otherwise: this.expression(node.whenFalse),
		};
	}

	/** The `Select` of a production site: `if (c) x = a; else x = b;` -> `Select{when: c, then: a, otherwise: b}`. */
	private producerSelect(node: TypeScript.IfStatement): Select {
		const thenValue = singleAssignRightOf(this.ts, node.thenStatement);
		const elseValue = node.elseStatement === undefined ? null : singleAssignRightOf(this.ts, node.elseStatement);
		const origin = this.firstTokenOrigin(node);
		return {
			type: "Select",
			family: "SELECT",
			origin,
			when: this.expression(node.expression),
			then: thenValue === null ? { type: "Ident", family: "IDENT", origin, name: "" } : this.expression(thenValue),
			otherwise: elseValue === null ? null : this.expression(elseValue),
		};
	}

	private callExpression(node: TypeScript.CallExpression): IrExpression {
		const callee = node.expression.getText();
		const calleeLeaves = this.calleeLeavesOf(node.expression);
		const called = calleeLeaves.find(leaf => leaf.kind === "target");
		const origin = called?.origin ?? this.originOf(node.expression);
		this.calls.push({ name: callee, origin });
		return {
			type: "Call",
			family: "CALL",
			origin,
			callee,
			calleeLeaves,
			args: node.arguments.map(arg =>
				this.ts.isSpreadElement(arg)
					? { type: "Spread", family: "SPREAD", origin: this.originOf(arg), expression: this.expression(arg.expression) }
					: this.expression(arg as TypeScript.Expression)
			),
		};
	}

	/**
	 * The leaves of a written callee: every called name (`a().b` → `b`, `a`;
	 * `Object.keys(require(p)).sort` → `sort`, `keys`, `require`) and every
	 * identifier inside the callee's nested call arguments — each with the span
	 * where it was written. The names are the words the projection counts; the
	 * spans are what the observation's place points at.
	 */
	private calleeLeavesOf(expr: TypeScript.Expression): readonly CalleeLeafIr[] {
		const ts = this.ts;
		const leaves: CalleeLeafIr[] = [];
		const nameOf = (callee: TypeScript.Expression): CalleeLeafIr | null => {
			let current = callee;
			while (ts.isParenthesizedExpression(current)) current = current.expression;
			if (ts.isPropertyAccessExpression(current)) {
				return { kind: "target", name: current.name.text, origin: this.originOf(current.name) };
			}
			if (ts.isIdentifier(current)) return { kind: "target", name: current.text, origin: this.originOf(current) };
			return null;
		};
		const outer = nameOf(expr);
		if (outer !== null) leaves.push(outer);
		// an identifier that is the object of a property access (`obj` in `obj.x`) is a
		// path segment, not an identifier position: `obj.x` is one written name
		const isPathSegment = (node: TypeScript.Identifier): boolean => {
			const parent = (node as { readonly parent?: TypeScript.Node }).parent;
			return parent !== undefined && ts.isPropertyAccessExpression(parent) && parent.expression === node;
		};
		const identifiersIn = (node: TypeScript.Node): void => {
			if (ts.isCallExpression(node)) {
				visitCall(node);
				return;
			}
			if (ts.isIdentifier(node) && !isPathSegment(node)) {
				leaves.push({ kind: "identifier", name: node.text, origin: this.originOf(node) });
				return;
			}
			node.forEachChild(identifiersIn);
		};
		const visitCall = (call: TypeScript.CallExpression): void => {
			const named = nameOf(call.expression);
			if (named !== null) leaves.push(named);
			// only calls nested in the callee expression, never the names of its chain
			const callsInCallee = (node: TypeScript.Node): void => {
				if (ts.isCallExpression(node)) visitCall(node);
				else node.forEachChild(callsInCallee);
			};
			call.expression.forEachChild(callsInCallee);
			for (const arg of call.arguments) identifiersIn(arg);
		};
		expr.forEachChild((node: TypeScript.Node): void => {
			if (ts.isCallExpression(node)) visitCall(node);
			else node.forEachChild(identifiersIn);
		});
		return leaves;
	}

	private objectLiteral(node: TypeScript.ObjectLiteralExpression): IrExpression {
		const ts = this.ts;
		const members: ObjectMemberIr[] = node.properties.map(prop => {
			if (ts.isSpreadAssignment(prop)) return { name: null, value: this.expression(prop.expression) };
			if (ts.isShorthandPropertyAssignment(prop)) {
				return { name: prop.name.getText(), value: this.expression(prop.name) };
			}
			if (ts.isPropertyAssignment(prop)) {
				return { name: prop.name.getText(), value: this.expression(prop.initializer) };
			}
			// A method or accessor member (`{ getSnapshot() { … } }`) names a member
			// without a property initializer: its name is the value this IR keeps
			// (the body is compared only at the function level, not as one member).
			const named = prop as { readonly name?: TypeScript.PropertyName };
			const name = named.name?.getText() ?? prop.getText();
			return { name, value: { type: "Ident", family: "IDENT", origin: this.originOf(prop), name } };
		});
		return { type: "ObjectLit", family: "OBJECT", origin: this.originOf(node), members };
	}

	private template(node: TypeScript.TemplateExpression): IrExpression {
		const spans = node.templateSpans.map(span => ({
			text: span.literal.getText(),
			expression: this.expression(span.expression),
		}));
		return { type: "Template", family: "TEMPLATE", origin: this.originOf(node), head: node.head.text, spans };
	}

	/** The origin span of a node: its written text, start and end (0-based, end exclusive). */
	private originOf(node: TypeScript.Node): IrOrigin {
		return originSpanOf(this.sourceFile, node);
	}

	/** The span of the node's first token — the keyword a construct is named by
	 *  (`if`, `switch`, `while`, `for`, `do`, `return`, `!`). */
	private firstTokenOrigin(node: TypeScript.Node): IrOrigin {
		const first = node.getChildren(this.sourceFile)[0];
		return this.originOf(first ?? node);
	}

	/** The span of the node's last token (`i++` — the operator stands at the end). */
	private lastTokenOrigin(node: TypeScript.Node): IrOrigin {
		const children = node.getChildren(this.sourceFile);
		return this.originOf(children[children.length - 1] ?? node);
	}

	/**
	 * The relations of the function body it built, next to its normal form (§2.6
	 * "Relations — part of the normal form"). Only a relation to ANOTHER piece becomes a
	 * relation:
	 *
	 *   `call`         — a callee written as an identifier or a property access that names
	 *                    a module symbol (an imported name, or a global like `Math.pow`);
	 *   `call`/`class` — a `new X()` site.
	 *
	 * Local identifiers and assignments inside the body are NOT relations — they stay in
	 * `CanonicalFunctionIR.assignments` (§2.6: a local read or assignment "remains in the
	 * normal form of the body"). `new` sites are collected here because the IR builds no
	 * node for them: §2.6 counts the relation, the IR keeps the shape.
	 */
	collectRelations(localKey: string, privateNames: ReadonlySet<string>): Relation[] {
		const ts = this.ts;
		const relations: Relation[] = [];
		const seen = new Set<string>();
		const push = (kind: string, subkind: string | null, target: string, node: TypeScript.Node): void => {
			const key = `${kind}\u0000${String(subkind)}\u0000${target}`;
			if (seen.has(key)) return;
			seen.add(key);
			relations.push({ from: localKey, kind, subkind, target, line: this.originOf(node).line });
		};
		const rootOf = (name: string): string => name.split(".")[0] ?? name;
		const isAccess = (node: TypeScript.Node): node is TypeScript.PropertyAccessExpression | TypeScript.ElementAccessExpression =>
			ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
		const isAssignment = (node: TypeScript.Node): node is TypeScript.BinaryExpression =>
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
			node.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
		const parentOf = (node: TypeScript.Node): TypeScript.Node | undefined =>
			(node as { readonly parent?: TypeScript.Node }).parent;

		const visit = (node: TypeScript.Node): void => {
			if (ts.isNewExpression(node)) {
				push("call", "class", node.expression.getText(), node);
				return;
			}
			if (ts.isCallExpression(node)) {
				const callee = node.expression;
				if (ts.isIdentifier(callee) || ts.isPropertyAccessExpression(callee)) {
					const target = callee.getText();
					// a callee rooted at one of the body's own names is private to it, not a relation
					if (isModuleSymbolPath(target) && !privateNames.has(rootOf(target)) && !privateNames.has(target)) {
						push("call", null, target, node);
					}
				}
			}
			if (isAssignment(node)) {
				const left = node.left;
				if (isAccess(left)) push("mutate", null, left.getText(), left);
			}
			if (isAccess(node)) {
				const parent = parentOf(node);
				const isNestedAccess = parent !== undefined && isAccess(parent) && parent.expression === node;
				const isCallee =
					parent !== undefined &&
					((ts.isCallExpression(parent) && parent.expression === node) ||
						(ts.isNewExpression(parent) && parent.expression === node));
				const isWriteLeft = parent !== undefined && isAssignment(parent) && parent.left === node;
				const isTag = parent !== undefined && ts.isTaggedTemplateExpression(parent) && parent.tag === node;
				if (!isNestedAccess && !isCallee && !isWriteLeft && !isTag) {
					push("read", null, node.getText(), node);
				}
			}
			// a nested function has its own body and its own relations — do not descend
			if (isFunctionLike(node)) return;
			node.forEachChild(visit);
		};
		// The body of an arrow can BE the expression (`v => Math.round(v)`), not a block that
		// holds it: `forEachChild` on an expression walks its arguments and nothing else, so the
		// expression itself is visited first and a call written as the whole body is counted.
		visit(this.body);

		return relations;
	}
}

// --- the relations of one source file (§2.6 "Relations — part of the normal form") ---------------

/**
 * The module-level relations of one source file, as written (§2.6 table, the `ast/` rows):
 *
 *   `import`       — `import { x } from "…"`;
 *   `typeImport`   — `import type { T } from "…"`, §4.3: a type-only import has its own
 *                    relation name, so it needs no subkind;
 *   `export`       — `export { x } from "…"`, a re-export of someone else's symbol;
 *   `declare` + `extends` — `class A extends B`, `interface A extends B`;
 *   `declare` + `implements` — `class A implements C`. `extends` and `implements` are NOT
 *                    identified with each other (§2.6, the "entity" row: `extends` and
 *                    `implements` are different edges).
 *
 * The `from` of these relations is the file's own key: the statement is a fact of the file,
 * not of a piece inside it. `target` is written as the source wrote it — resolving a
 * specifier to a project file, a package or a global is the plugin's job (§1.3).
 */
const moduleRelationsOf = (file: TypeScript.SourceFile, from: string): Relation[] => {
	const ts = loadParser();
	const relations: Relation[] = [];
	const line = (node: TypeScript.Node): number => file.getLineAndCharacterOfPosition(node.getStart(file)).line;
	const specifierOf = (node: TypeScript.Node): string | null => {
		if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) return null;
		if (node.moduleSpecifier === undefined) return null;
		return node.moduleSpecifier.getText().replace(/^["']|["']$/g, "");
	};
	const declareOf = (node: TypeScript.ClassDeclaration | TypeScript.InterfaceDeclaration, kind: "extends" | "implements"): Relation[] => {
		const bases = heritageBasesOf(ts, node, kind);
		return bases.map((base) => ({ from, kind: "declare", subkind: kind, target: base.getText(), line: line(base) }));
	};
	const pushState = (kind: "read" | "mutate", target: string, node: TypeScript.Node): void => {
		const nodeLine = line(node);
		if (relations.some((rel) => rel.from === from && rel.kind === kind && rel.target === target && rel.line === nodeLine)) return;
		relations.push({ from, kind, subkind: null, target, line: nodeLine });
	};

	for (const statement of file.statements) {
		const specifier = specifierOf(statement);
		if (specifier !== null) {
			if (ts.isImportDeclaration(statement)) {
				const isTypeOnly = statement.importClause?.isTypeOnly ?? false;
				relations.push({ from, kind: isTypeOnly ? "typeImport" : "import", subkind: null, target: specifier, line: line(statement) });
			} else {
				// a re-export is one statement about two files (§2.6 `export`: `<module>#<symbol>`)
				relations.push({ from, kind: "export", subkind: null, target: specifier, line: line(statement) });
			}
			continue;
		}
		if (ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement)) {
			relations.push(...declareOf(statement, "extends"), ...declareOf(statement, "implements"));
		}
	}
	// Nested declarations (a class or interface inside a namespace/module block) carry their
	// own heritage clauses; the walk below does not descend into a function body, because
	// the relations there belong to the body's own piece.
	const visit = (node: TypeScript.Node): void => {
		if (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return;
		if (ts.isNewExpression(node)) {
			const target = node.expression.getText();
			const seen = relations.some(
				(rel) => rel.kind === "call" && rel.subkind === "class" && rel.target === target && rel.line === line(node),
			);
			if (!seen) relations.push({ from, kind: "call", subkind: "class", target, line: line(node) });
			return;
		}
		if (
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
			node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
			(ts.isPropertyAccessExpression(node.left) || ts.isElementAccessExpression(node.left))
		) {
			pushState("mutate", node.left.getText(), node.left);
		}
		if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
			const parent = node.parent;
			const isNested =
				parent !== undefined &&
				(ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) &&
				parent.expression === node;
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
			const isTag = parent !== undefined && ts.isTaggedTemplateExpression(parent) && parent.tag === node;
			if (!isNested && !isCallee && !isWriteLeft && !isTag) pushState("read", node.getText(), node);
		}
		if (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) {
			if (node.parent !== undefined && ts.isSourceFile(node.parent)) {
				node.forEachChild(visit);
				return;
			}
			for (const relation of [...declareOf(node, "extends"), ...declareOf(node, "implements")]) {
				if (!relations.some((seen) => seen.target === relation.target && seen.line === relation.line)) relations.push(relation);
			}
		}
		node.forEachChild(visit);
	};
	file.forEachChild(visit);

	return relations;
};

/**
 * The relations of one file that belong to THE FILE and not to one function body (the §2.6 `ast/`
 * rows and the §4.1 call matrix): `import`, `typeImport`, `export`, `declare` with the `extends` /
 * `implements` subkinds, and `call` with the `class` subkind for a `new` written outside every
 * function body. The target is as the source wrote it; the codec resolves nothing (§1.3).
 */
export function tsModuleRelations(sourceText: string, from: string, fileName?: string): Relation[] {
	const ts = loadParser();
	const scriptKind = fileName !== undefined && fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
	const file = ts.createSourceFile(fileName ?? from, sourceText, ts.ScriptTarget.Latest, true, scriptKind);
	return moduleRelationsOf(file, from);
}

/** The expressions of one heritage clause (`extends`/`implements`) of a declaration. */
const heritageBasesOf = (
	ts: Parser,
	node: TypeScript.ClassDeclaration | TypeScript.InterfaceDeclaration,
	clause: "extends" | "implements",
): readonly TypeScript.ExpressionWithTypeArguments[] => {
	const heritage = node.heritageClauses?.find((item) => clause === "extends" ? item.token === ts.SyntaxKind.ExtendsKeyword : item.token === ts.SyntaxKind.ImplementsKeyword);
	return heritage === undefined ? [] : heritage.types;
};

// --- the normalizer -----------------------------------------------------------------------------------

/**
 * The direct transformation: source-file text -> the function's normal form (§2.5).
 * It finds a function in the text (a declaration or `const f = (…)`) and builds its IR
 * with canonicalization. If there is no function, `canonical` is `null` and the reason
 * is in `diagnostics`.
 */
export function tsFunctionToCanonicalIr(
	sourceText: string,
	fileName?: string,
	functionName?: string,
	options?: {
		/**
		 * WHICH declaration occurrence to normalize when one file declares the name
		 * several times: 0-based among the functions that carry `functionName`, in
		 * source order. `undefined` or omitted keeps the first-match default, so old
		 * callers are untouched.
		 */
		readonly occurrence?: number | undefined;
		/**
		 * The 0-based declaration start line as the caller's declaration walker read
		 * it (`NamedDeclaration.lineStart` minus 1). A line pin selects the matching
		 * function by place and outranks `occurrence`.
		 */
		readonly lineStart?: number | undefined;
	},
): NormalizeResult<CanonicalFunctionIR | null> & { readonly relations: readonly Relation[] } {
	const ts = loadParser();
	const scriptKind = fileName !== undefined && fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
	const file = ts.createSourceFile(fileName ?? "source.ts", sourceText, ts.ScriptTarget.Latest, true, scriptKind);

	const fn = findFunction(file, functionName, { occurrence: options?.occurrence, lineStart: options?.lineStart });
	if (fn === null) {
		return { canonical: null, relations: [], diagnostics: ["no function found in the given text"], meta: { fileName: fileName ?? null } };
	}
	const body = bodyOf(fn);
	if (body === null) {
		return { canonical: null, relations: [], diagnostics: ["the found function has no body"], meta: { fileName: fileName ?? null } };
	}

	const parameters = new Set<string>(
		fn.parameters.map(param => (ts.isIdentifier(param.name) ? param.name.text : param.name.getText()))
	);
	const builder = new IrBuilder(ts, file, body, parameters);
	const nodes = ts.isBlock(body) ? builder.build(body) : builder.buildExpressionBody(body);

	let usesThis = false;
	let usesArguments = false;
	// Layer-1 (written-form) counters and the this/arguments flags, one pass over the
	// original AST (§2.5, Example 5): the words `return`, the ternaries, the `if`s and the
	// `switch`es AS WRITTEN. Nested functions have their own body — not descended into.
	const written = { returns: 0, ternaries: 0, ifs: 0, switches: 0 };
	const scanKeywords = (node: TypeScript.Node): void => {
		if (node.kind === ts.SyntaxKind.ThisKeyword) usesThis = true;
		if (ts.isIdentifier(node) && node.text === "arguments") usesArguments = true;
		if (ts.isReturnStatement(node)) written.returns += 1;
		if (ts.isConditionalExpression(node)) written.ternaries += 1;
		if (ts.isIfStatement(node)) written.ifs += 1;
		if (ts.isSwitchStatement(node)) written.switches += 1;
		if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node)) return;
		node.forEachChild(scanKeywords);
	};
	// the whole-body walk: this/arguments even deep inside (in branches, loops)
	const scanBody = fn.body as TypeScript.Block | TypeScript.Expression | undefined;
		if (scanBody !== undefined) scanBody.forEachChild(scanKeywords);

	const returnTypeOrigin: IrOrigin | null = fn.type === undefined ? null : originSpanOf(file, fn.type);

	const signatureNameOrigin: IrOrigin = originSpanOf(file, nameNodeOf(fn));

	const signature: SignatureIr = {
		name: nameOfFunction(fn),
		nameOrigin: signatureNameOrigin,
		parameters: fn.parameters.map(parameterIrOf),
		returnType: fn.type?.getText() ?? null,
		returnTypeOrigin,
		usesThis,
		usesArguments,
	};

	const canonical: CanonicalFunctionIR = {
		signature,
		nodes,
		calls: builder.derived.calls,
		returns: builder.derived.returns,
		branches: builder.derived.branches,
		assignments: builder.derived.assignments,
		names: declaredNamesOf(ts, fn),
		written,
	};

	// The relations of this piece come from THE SAME codec call as its form (§2.3 step 2:
	// "the codec counts the form of each piece AND its relations", one pass, no second
	// parse). The local-key of the piece is the name the source gives it.
	const relations = builder.collectRelations(nameOfFunction(fn), privateNamesOf(ts, fn));

	return { canonical, relations, diagnostics: [], meta: { fileName: fileName ?? null } };
}

