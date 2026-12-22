// ONE TASK: WHICH FILE DOES THIS IMPORT LEAD TO. The text of one file and the
// project's aliases and tsconfig go in; for every import, re-export, `require`
// and dynamic `import` the specifier, its kind, the names it carries and the file
// it resolves to (or the reason it resolves to none) come out.
//
// This is the only module of the package that reaches TypeScript, and it does so
// lazily: `createSourceFile` for one file and `resolveModuleName` for one
// specifier, never a Program. A caller that never asks for imports never loads
// the parser.
import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type * as TypeScript from "typescript";
import type { SourceFile } from "typescript";

import { aliasMappings, mergeMappings, tsconfigMappings } from "./aliases";
import type { ImportAlias, PathMappings } from "./aliases";

/** The parser module as it is used here; the rest of its surface is not ours. */
type TsModule = typeof TypeScript;

/** The parser, loaded from the caller's own install on first use. */
const requireTs = (): TsModule => createRequire(import.meta.url)("typescript") as TsModule;

/** How a specifier entered a file. */
export type ImportKind = "import" | "export" | "type" | "dynamic" | "require";

/** One name a statement binds: what the file calls it, and what it stands for. */
export type ImportName = { local: string; imported: string };

/** One statement about another file, before the specifier is turned into a file. */
export type ImportStatement = { specifier: string; kind: ImportKind; names: ImportName[] };

/** One name a file's text offers to whoever imports it. */
export type ExportName = { local: string; exported: string };

/** Everything one file says about other files. */
export type ModuleImports = { imports: ImportStatement[]; exports: ExportName[] };

/**
 * The three fates of one specifier:
 * - `project` — it resolved to a file of the tree;
 * - `external` — it resolved to a library (an external library import, or a file
 *   inside a `node_modules` folder);
 * - `unresolved` — TypeScript resolved nothing at all.
 */
export type ImportOutcome = "project" | "external" | "unresolved";

/** One statement plus the file it leads to, or `null` when it leads to none. */
export type ResolvedImport = ImportStatement & {
	file: string | null;
	external: boolean;
	outcome: ImportOutcome;
};

/** What one file is resolved under: its name, the compiler options and an optional host. */
export type ResolveContext = {
	fileName: string;
	options: TypeScript.CompilerOptions;
	host?: TypeScript.ModuleResolutionHost;
};

/** What the one entry is asked: the file, its text, and where its aliases come from. */
export type ImportRequest = {
	fileName: string;
	/** One tsconfig, a list of them (a monorepo's sub-projects), or `null` = the file's own nearest config. */
	tsconfig?: string | readonly string[] | null;
	/** Aliases the project declares outside TypeScript. */
	aliases?: readonly ImportAlias[];
	/** The root an alias location is resolved against. */
	root?: string;
	host?: TypeScript.ModuleResolutionHost;
};

/** What {@link compilerOptionsOf} reads. */
export type CompilerOptionsRequest = {
	tsconfig?: string | readonly string[] | null;
	aliases?: readonly ImportAlias[];
	root?: string;
	fileName?: string;
};

/** The `ts.ScriptKind` names this module selects by file extension. */
type ScriptKindName = "TS" | "TSX" | "JS" | "JSX" | "JSON";

/** Which script kind a file extension selects; anything unlisted is plain `TS`. */
const SCRIPT_KIND_BY_EXTENSION: Readonly<Record<string, ScriptKindName>> = {
	".tsx": "TSX",
	".jsx": "JSX",
	".js": "JS",
	".mjs": "JS",
	".cjs": "JS",
	".json": "JSON",
};

/** The extension of `fileName`, lowercased, or an empty string when it has none. */
const extensionOf = (fileName: string): string => {
	const dot = fileName.lastIndexOf(".");

	return dot === -1 ? "" : fileName.slice(dot).toLowerCase();
};

/** The script kind TypeScript would pick for `fileName` in a project. */
const scriptKindOf = (ts: TsModule, fileName: string): number => {
	const kind = SCRIPT_KIND_BY_EXTENSION[extensionOf(fileName)] ?? "TS";

	return ts.ScriptKind[kind];
};

/**
 * Parse one file's text into a `SourceFile`. `fileName` decides the script kind
 * and is what diagnostics point at; nothing is read from disk.
 */
const parseSource = (text: string, fileName: string): SourceFile => {
	const ts = requireTs();

	return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false, scriptKindOf(ts, fileName));
};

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
const reExportNames = (ts: TsModule, node: TypeScript.ExportDeclaration): ImportName[] => {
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
const exportNamesOf = (ts: TsModule, node: TypeScript.Node): ExportName[] => {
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
 * Everything one file says about other files, from its text; `fileName` only
 * decides the script kind and is never read.
 */
export const scanImports = (text: string, fileName: string): ModuleImports => {
	const ts = requireTs();
	const sourceFile = parseSource(text, fileName);
	const imports: ImportStatement[] = [];
	const exports: ExportName[] = [];
	const walk = (node: TypeScript.Node): void => {
		if (ts.isImportDeclaration(node)) {
			const specifier = stringOf(ts, node.moduleSpecifier);
			if (specifier !== null) imports.push({ specifier, kind: isTypeOnly(ts, node.importClause) ? "type" : "import", names: clauseNames(ts, node.importClause) });
		} else if (ts.isExportDeclaration(node)) {
			// A re-export is one statement about two files: a row for the export table
			// and an edge in this direction.
			const specifier = stringOf(ts, node.moduleSpecifier);
			if (specifier !== null) imports.push({ specifier, kind: node.isTypeOnly ? "type" : "export", names: reExportNames(ts, node) });
		} else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
			const specifier = stringOf(ts, node.moduleReference.expression);
			if (specifier !== null) imports.push({ specifier, kind: "import", names: [{ local: node.name.text, imported: "*" }] });
		} else if (ts.isCallExpression(node)) {
			// `require("x")` is a call, `import("x")` a call whose callee is the keyword
			// itself: both are edges, and nothing else in a file is.
			const specifier = node.arguments.length === 1 ? stringOf(ts, node.arguments[0]) : null;
			if (specifier !== null && node.expression.kind === ts.SyntaxKind.ImportKeyword) imports.push({ specifier, kind: "dynamic", names: [] });
			else if (specifier !== null && ts.isIdentifier(node.expression) && node.expression.text === "require") imports.push({ specifier, kind: "require", names: [] });
		}
		ts.forEachChild(node, walk);
	};
	for (const statement of sourceFile.statements) {
		walk(statement);
		for (const name of exportNamesOf(ts, statement)) exports.push(name);
	}

	return { imports, exports };
};

const inNodeModules = (file: string): boolean => file.split(/[\\/]/).includes("node_modules");

/**
 * Each statement turned into the file it leads to: `ts.resolveModuleName` with
 * one cache per call, no Program. `external` stays the one-flag reading of the
 * outcome — `external === (outcome !== "project")`.
 */
export const resolveImports = (imports: ImportStatement[], context: ResolveContext): ResolvedImport[] => {
	const ts = requireTs();
	const host = context.host ?? ts.sys;
	const canonical = (name: string): string => (ts.sys.useCaseSensitiveFileNames ? name : name.toLowerCase());
	const cache = ts.createModuleResolutionCache(dirname(context.fileName), canonical, context.options);
	const answers = new Map<string, { file: string | null; outcome: ImportOutcome; external: boolean }>();

	return imports.map((statement) => {
		let answer = answers.get(statement.specifier);
		if (answer === undefined) {
			const resolved = ts.resolveModuleName(statement.specifier, context.fileName, context.options, host, cache).resolvedModule;
			const file = resolved === undefined ? null : resolved.resolvedFileName;
			const outcome: ImportOutcome = file === null ? "unresolved" : resolved?.isExternalLibraryImport === true || inNodeModules(file) ? "external" : "project";
			answer = { file, outcome, external: outcome !== "project" };
			answers.set(statement.specifier, answer);
		}

		return { ...statement, file: answer.file, external: answer.external, outcome: answer.outcome };
	});
};

/** A config that was read: where it sits on disk and what TypeScript made of it. */
type ParsedConfig = { configPath: string; options: TypeScript.CompilerOptions };

/**
 * The `paths` of one config, every target absolute against the config's own
 * `baseUrl` — or its own folder when it declares none — so they resolve where
 * TypeScript resolved them when it read the config by path.
 */
const pathsOfConfigOf = (config: ParsedConfig): PathMappings =>
	tsconfigMappings({ baseUrl: config.options.baseUrl ?? null, paths: config.options.paths ?? null }, dirname(config.configPath));

/** Layer one config's paths onto `options`, keeping every pattern: the caller's own stays first. */
const mergePaths = (options: TypeScript.CompilerOptions, extra: PathMappings): void => {
	options.paths = mergeMappings(options.paths ?? {}, extra);
};

/** The aliases mixed into the options: their folders absolute, and a declared alias wins where both name one pattern. */
const withAliases = (options: TypeScript.CompilerOptions, aliases: readonly ImportAlias[], root: string): TypeScript.CompilerOptions => {
	if (aliases.length === 0) return options;
	const declared = aliasMappings(aliases, root);

	return { ...options, baseUrl: root, paths: { ...(options.paths ?? {}), ...declared } };
};

/** One parsed config, or undefined when the file does not exist or even `ts` cannot read it — the same answer as no config at all. */
const parseConfigOf = (ts: TsModule, configPath: string): TypeScript.ParsedCommandLine | undefined => {
	try {
		return ts.getParsedCommandLineOfConfigFile(configPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
	} catch {
		return undefined;
	}
};

/** Read one config to its own options, or undefined when it cannot be read. */
const readConfigOf = (ts: TsModule, configPath: string): ParsedConfig | undefined => {
	const parsed = parseConfigOf(ts, configPath);

	return parsed === undefined ? undefined : { configPath, options: parsed.options };
};

/** Every given config, parsed, in the order given; an unreadable one drops out. */
const parseConfigsOf = (ts: TsModule, given: readonly string[]): (ParsedConfig | undefined)[] => given.map((configPath) => readConfigOf(ts, configPath));

/** Read one config by path, or undefined when there is none or it cannot be read. */
const describeConfigOf = (ts: TsModule, configPath: string | null): ParsedConfig | undefined => (configPath === null ? undefined : readConfigOf(ts, configPath));

/** The same file spelled one real way — symlink resolved where there is one, the given spelling otherwise. */
const realpathOrGiven = (name: string): string => {
	try {
		return realpathSync.native(name);
	} catch {
		return name;
	}
};

/** Whether a file lies inside a folder — the folder itself counts, at a segment edge only. */
const contains = (folder: string, file: string): boolean => file.startsWith(folder.endsWith("/") ? folder : folder + "/");

/** The nearest tsconfig above a file that is none of the skipped ones (by real path), or null when there is none. */
const nearestOtherConfigOf = (fileName: string, skip: string): string | null => {
	const skipped = new Set(skip.split("\n").filter((entry) => entry !== ""));
	let dir = dirname(fileName);
	for (;;) {
		const probe = join(dir, "tsconfig.json");
		if (existsSync(probe) && !skipped.has(realpathOrGiven(probe))) return probe;
		const parent = dirname(dir);
		if (parent === dir) return null;
		dir = parent;
	}
};

/** The nearest GIVEN config whose folder contains the file — deeper folders first. */
const describingConfigOf = (parsed: readonly (ParsedConfig | undefined)[], fileName: string): ParsedConfig | undefined => {
	let describing: ParsedConfig | undefined;
	for (const entry of parsed) {
		if (entry === undefined || !contains(dirname(entry.configPath), fileName)) continue;
		if (describing === undefined || dirname(entry.configPath).length > dirname(describing.configPath).length) describing = entry;
	}

	return describing;
};

/** The config a file with no describing one falls back to: its own nearest, else the first given. */
const fallbackConfigOf = (parsed: readonly (ParsedConfig | undefined)[], ts: TsModule, fileName: string): ParsedConfig | undefined => {
	const own = describeConfigOf(ts, nearestOtherConfigOf(fileName, ""));

	return own ?? parsed.find((entry): entry is ParsedConfig => entry !== undefined);
};

/**
 * Resolve a file under the config that describes it: that config's paths first,
 * every other given config's appended, then the file's own upward config when
 * the describing one is a given one, and the declared aliases last.
 */
const resolveUnderDescribing = (parsed: readonly (ParsedConfig | undefined)[], ts: TsModule, fileName: string, aliases: readonly ImportAlias[], root: string): TypeScript.CompilerOptions => {
	const readable = parsed.filter((entry): entry is ParsedConfig => entry !== undefined);
	const describing = describingConfigOf(parsed, fileName) ?? fallbackConfigOf(parsed, ts, fileName);
	if (describing === undefined) return compilerOptionsOf({ tsconfig: null, aliases, root, fileName });
	const options: TypeScript.CompilerOptions = { ...describing.options };
	if (describing.options.paths !== undefined) options.paths = pathsOfConfigOf(describing);
	for (const other of readable) {
		if (other.configPath === describing.configPath) continue;
		mergePaths(options, pathsOfConfigOf(other));
	}
	if (readable.some((entry) => entry.configPath === describing.configPath)) {
		const own = describeConfigOf(ts, nearestOtherConfigOf(fileName, describing.configPath));
		if (own !== undefined) mergePaths(options, pathsOfConfigOf(own));
	}

	return withAliases(options, aliases, root);
};

/** The compiler options one file is resolved under — under the config that
 * describes it. The first parameter is ONE tsconfig or a LIST of them; a config
 * stays faithful to how it was read by path, its `baseUrl` and `paths` relative
 * to its own folder, never re-rooted to the caller's root.
 *
 * WHEN THE CALLER NAMES NO CONFIG, the file's OWN nearest `tsconfig.json` describes
 * it: a project that never spelled its config in the lint options still resolves
 * its `paths` aliases, which is how the project itself builds.
 */
export const compilerOptionsOf = ({ tsconfig = null, aliases = [], root = "", fileName }: CompilerOptionsRequest = {}): TypeScript.CompilerOptions => {
	const ts = requireTs();
	const given: readonly string[] = tsconfig === null ? [] : Array.isArray(tsconfig) ? tsconfig : [tsconfig as string];
	const parsed = parseConfigsOf(ts, given);
	if (fileName !== undefined && parsed.some((entry) => entry !== undefined)) return resolveUnderDescribing(parsed, ts, fileName, aliases, root);
	// No config was named: the file's own upward search answers, exactly as the
	// project's compiler would.
	const base = parsed.find((entry): entry is ParsedConfig => entry !== undefined) ?? describeConfigOf(ts, fileName === undefined ? null : nearestOtherConfigOf(fileName, ""));
	if (base !== undefined) {
		const own = fileName === undefined ? undefined : describeConfigOf(ts, nearestOtherConfigOf(fileName, base.configPath));
		const options = own === undefined ? base.options : { ...base.options, paths: { ...pathsOfConfigOf(own), ...(base.options.paths ?? {}) } };

		return withAliases(options, aliases, root);
	}

	const { JsxEmit, ModuleKind, ModuleResolutionKind, ScriptTarget } = ts;

	return withAliases({ allowJs: true, jsx: JsxEmit.Preserve, module: ModuleKind.ESNext, moduleResolution: ModuleResolutionKind.Bundler, target: ScriptTarget.ESNext, skipLibCheck: true }, aliases, root);
};

/**
 * The source extensions a project's compiler options admit: TypeScript's own
 * extension vocabulary, driven by the tsconfig alone (§1.3 "Ban: no lists in
 * code"). A TS project always takes `.ts`/`.tsx` and the `.mts`/`.cts`
 * module-format spellings TypeScript compiles in any TS project; the JS family
 * joins only when `allowJs` is on. No project-specific list lives here — the
 * options are the project's answer.
 */
export const extensionsOf = (options: TypeScript.CompilerOptions): readonly string[] => {
	const extensions: string[] = [".ts", ".tsx", ".mts", ".cts"];
	if (options.allowJs === true) extensions.push(".js", ".jsx");

	return extensions;
};

/**
 * The path pattern keys a config declares, in the order the file spells them: a
 * bare key is a file, a `/*` key is the keys of its folder. Only the keys are
 * read, not their targets. An unreadable config is the same answer as no config,
 * and a list is read in order, keys without repeats.
 */
export const pathsKeysOf = (tsconfig: string | null | readonly string[]): string[] => {
	const ts = requireTs();
	const given: readonly string[] = tsconfig === null ? [] : Array.isArray(tsconfig) ? tsconfig : [tsconfig as string];
	const keys: string[] = [];
	for (const config of parseConfigsOf(ts, given)) {
		if (config === undefined || config.options.paths === undefined) continue;
		for (const key of Object.keys(config.options.paths)) if (!keys.includes(key)) keys.push(key);
	}

	return keys;
};

/**
 * The one entry: every statement of a file with the file it leads to. The
 * specifier, its kind and its names come from the text; the target comes from
 * the caller's tsconfig and aliases.
 */
export const importsOf = (text: string, request: ImportRequest): ResolvedImport[] => {
	const scanned = scanImports(text, request.fileName);
	const options = compilerOptionsOf({ tsconfig: request.tsconfig, aliases: request.aliases, root: request.root, fileName: request.fileName });

	return resolveImports(scanned.imports, { fileName: request.fileName, options, host: request.host });
};
