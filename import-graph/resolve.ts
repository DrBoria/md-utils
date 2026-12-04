// FROM A SPECIFIER TO A FILE: `ts.resolveModuleName` with one cache per call and no
// Program, plus the compiler options a file is resolved under. A specifier that
// lands outside the project is not an edge of it, and an unreadable tsconfig is
// the same answer as no tsconfig at all.
import { dirname } from "node:path";

import type * as TypeScript from "typescript";

import { requireTs } from "./parse";
import type { TsModule } from "./parse";
import type { ImportEdge, ResolvedEdge } from "./types";

/** What a file is resolved with: its name, the options and an optional host. */
export type ResolveContext = { fileName: string; options: TypeScript.CompilerOptions; host?: TypeScript.ModuleResolutionHost };

const inNodeModules = (file: string): boolean => file.split(/[\\/]/).includes("node_modules");

/**
 * Each edge turned into a file: `ts.resolveModuleName` with one cache per call, no
 * Program. An answer outside this project (`external`) is not an edge of it.
 */
export function resolveImports(edges: ImportEdge[], context: ResolveContext): ResolvedEdge[] {
	const ts = requireTs();
	const host = context.host ?? ts.sys;
	const canonical = (name: string): string => (ts.sys.useCaseSensitiveFileNames ? name : name.toLowerCase());
	const cache = ts.createModuleResolutionCache(dirname(context.fileName), canonical, context.options);
	const answers = new Map<string, { resolved: string | null; external: boolean }>();

	return edges.map((edge) => {
		let answer = answers.get(edge.spec);
		if (answer === undefined) {
			const module = ts.resolveModuleName(edge.spec, context.fileName, context.options, host, cache).resolvedModule;
			const resolved = module === undefined ? null : module.resolvedFileName;
			answer = { resolved, external: resolved === null || module?.isExternalLibraryImport === true || inNodeModules(resolved ?? "") };
			answers.set(edge.spec, answer);
		}

		return { ...edge, resolved: answer.resolved, external: answer.external };
	});
}

/**
 * The options a file is resolved under: its tsconfig's, or the permissive defaults of
 * a project that has none (what a single-file program would use).
 */
export function compilerOptionsOf(tsconfigPath: string | null, ts: TsModule = requireTs()): TypeScript.CompilerOptions {
	if (tsconfigPath !== null) {
		try {
			const parsed = ts.getParsedCommandLineOfConfigFile(tsconfigPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
			if (parsed !== undefined) return parsed.options;
		} catch {
			// A config even `ts` cannot read is the same answer as no config at all.
		}
	}

	const { JsxEmit, ModuleKind, ModuleResolutionKind, ScriptTarget } = ts;

	return { allowJs: true, jsx: JsxEmit.Preserve, module: ModuleKind.ESNext, moduleResolution: ModuleResolutionKind.Bundler, target: ScriptTarget.ESNext, skipLibCheck: true };
}
