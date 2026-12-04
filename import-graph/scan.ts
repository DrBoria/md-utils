// AN IMPORT GRAPH FROM SYNTAX ALONE: one `ts.createSourceFile` per file, no Program,
// no checker, nothing read that the caller did not hand over. A file's edges cost about
// a millisecond; a Program for the same file costs a second.
//
// WHY IT IS A PRIMITIVE OF ITS OWN. The same question is asked by every tool that
// builds an index of a repository; what differs is only the table the answer is
// stored in. So the scan and the resolution are pure functions of a file name, its
// text and the caller's tsconfig — no tool, no repository, no table.
import type * as TypeScript from "typescript";

import type { ExportRow, ImportEdge, ImportName, ModuleScan } from "./types";
import { parseTs, requireTs } from "./parse";
import type { TsModule } from "./parse";

const stringOf = (ts: TsModule, node: TypeScript.Node | undefined): string | null => (node !== undefined && ts.isStringLiteral(node) ? node.text : null);
const hasModifier = (ts: TsModule, node: TypeScript.Node, kind: TypeScript.SyntaxKind): boolean =>
	ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);

/** `import a, {b as c} from x` and `import * as ns from x`, as names. */
const clauseNames = (ts: TsModule, clause: TypeScript.ImportClause | undefined): ImportName[] => {
	if (clause === undefined) return [];
	const names: ImportName[] = [];
	if (clause.name !== undefined) names.push({ local: clause.name.text, imported: "default" });
	const bindings = clause.namedBindings;
	if (bindings === undefined) return names;
	if (ts.isNamespaceImport(bindings)) names.push({ local: bindings.name.text, imported: "*" });
	else for (const element of bindings.elements) names.push({ local: element.name.text, imported: (element.propertyName ?? element.name).text });
	return names;
};

/** `import type {A}`, `import {type A, type B}` — every name is a type. */
const isTypeOnly = (ts: TsModule, clause: TypeScript.ImportClause | undefined): boolean => {
	const bindings = clause?.namedBindings;
	if (clause === undefined) return false;
	if (clause.isTypeOnly) return true;

	return bindings !== undefined && ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly);
};

/** `export {a as b} from x`, `export * as N from x`, `export * from x`. */
const exportNames = (ts: TsModule, node: TypeScript.ExportDeclaration): ImportName[] => {
	if (node.exportClause !== undefined && ts.isNamespaceExport(node.exportClause)) return [{ local: node.exportClause.name.text, imported: "*" }];
	if (node.exportClause === undefined || !ts.isNamedExports(node.exportClause)) return [];

	return node.exportClause.elements.map((element) => ({ local: element.name.text, imported: (element.propertyName ?? element.name).text }));
};

/** The declared name of a statement, when it has one a string can hold. */
const declaredName = (ts: TsModule, node: TypeScript.Node): string | null => {
	if (ts.isVariableStatement(node)) {
		const declaration = node.declarationList.declarations[0];

		return declaration !== undefined && ts.isIdentifier(declaration.name) ? declaration.name.text : null;
	}
	if (!ts.isClassDeclaration(node) && !ts.isInterfaceDeclaration(node) && !ts.isFunctionDeclaration(node) && !ts.isEnumDeclaration(node) && !ts.isTypeAliasDeclaration(node)) return null;

	return node.name?.text ?? null;
};

/** What one top-level statement offers: `export default`, `export const`, `export {…}`. */
const exportRowsOf = (ts: TsModule, node: TypeScript.Node): ExportRow[] => {
	if (ts.isExportDeclaration(node)) {
		if (node.exportClause !== undefined && ts.isNamedExports(node.exportClause))
			return node.exportClause.elements.map((element) => ({ local: (element.propertyName ?? element.name).text, exported: element.name.text }));
		if (node.exportClause !== undefined && ts.isNamespaceExport(node.exportClause)) return [{ local: "*", exported: node.exportClause.name.text }];

		return node.exportClause === undefined ? [{ local: "*", exported: "*" }] : [];
	}
	if (ts.isExportAssignment(node)) return [{ local: ts.isIdentifier(node.expression) ? node.expression.text : "default", exported: "default" }];
	if (!hasModifier(ts, node, ts.SyntaxKind.ExportKeyword)) return [];
	const name = declaredName(ts, node);
	if (hasModifier(ts, node, ts.SyntaxKind.DefaultKeyword)) return [{ local: name ?? "default", exported: "default" }];

	return name === null ? [] : [{ local: name, exported: name }];
};

/**
 * Everything one file says about other files, from its text; `fileName` only decides
 * the script kind and is never read.
 */
export function scanModule(fileName: string, text: string): ModuleScan {
	const ts = requireTs();
	const sourceFile = parseTs(text, fileName);
	const imports: ImportEdge[] = [];
	const exports: ExportRow[] = [];
	const walk = (node: TypeScript.Node): void => {
		if (ts.isImportDeclaration(node)) {
			const spec = stringOf(ts, node.moduleSpecifier);
			if (spec !== null) imports.push({ spec, kind: isTypeOnly(ts, node.importClause) ? "type" : "import", names: clauseNames(ts, node.importClause) });
		} else if (ts.isExportDeclaration(node)) {
			// A re-export is one statement about two files: a row for the export table and
			// an edge in this direction.
			const spec = stringOf(ts, node.moduleSpecifier);
			if (spec !== null) imports.push({ spec, kind: node.isTypeOnly ? "type" : "export", names: exportNames(ts, node) });
		} else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
			const spec = stringOf(ts, node.moduleReference.expression);
			if (spec !== null) imports.push({ spec, kind: "import", names: [{ local: node.name.text, imported: "*" }] });
		} else if (ts.isCallExpression(node)) {
			// `require("x")` is a call, `import("x")` a call whose callee is the keyword
			// itself: both are edges, and nothing else in a file is.
			const spec = node.arguments.length === 1 ? stringOf(ts, node.arguments[0]) : null;
			if (spec !== null && node.expression.kind === ts.SyntaxKind.ImportKeyword) imports.push({ spec, kind: "dynamic", names: [] });
			else if (spec !== null && ts.isIdentifier(node.expression) && node.expression.text === "require") imports.push({ spec, kind: "require", names: [] });
		}
		ts.forEachChild(node, walk);
	};
	for (const statement of sourceFile.statements) {
		walk(statement);
		for (const row of exportRowsOf(ts, statement)) exports.push(row);
	}

	return { imports, exports };
}
