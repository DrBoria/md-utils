import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

// ── READING THE PROJECT'S ESLINT CONFIG ────────────────────────────────────
//
// The tools have two ways in: ESLint loads the config and hands their rule its
// options, or a CLI runs outside ESLint and has to find the same settings on its
// own. The second way used to be `require(config.js)` in each script, which works
// for exactly one flavour of config and reads exactly one block. This module is
// the one reader: it finds the file ESLint would find, loads it whether it is
// CommonJS or ESM, and hands back the blocks and the `md-code` options in them.
//
// Deliberately NOT a config loader: no `extends`, no `files` matching, no defaults
// of its own. It reports what the file SAYS, and the caller decides what an absent
// value means — the tools' own defaults stay the tools' business.

/** The names ESLint itself looks for, in the order it looks. */
const CONFIG_FILES = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs"] as const;

type ConfigBlock = { [key: string]: unknown };

/** A config as read from disk: the file, its blocks in order, its ignore lists. */
type LoadedEslintConfig = {
	file: string;
	// An exported array is the blocks; a single exported object is one block.
	blocks: ConfigBlock[];
	// The global ignore list: what the config says ESLint itself skips. The array's own
	// `ignores` property (how a repository root config states it) plus every block that is
	// only an `ignores` list; a block that scopes its ignores to `files` is not global and
	// is left to the rule whose options carry it.
	ignores: string[];
};

/** The tools a `md-code` rule can belong to, by rule-id prefix. */
const TOOL_OF: readonly (readonly [RegExp, MdCodeToolName])[] = [
	[/^md-code-utils\//, "utils"],
	[/^md-code-entities\//, "entities"],
	[/^md-code-components\//, "components"],
	[/^md-code\//, "fa"],
];

type MdCodeToolName = "utils" | "entities" | "components" | "fa";

/** The options one tool's rule was given, keyed by the tool that was given them. */
type MdCodeSettings = {
	/** The config these settings came from, `null` when there was none. */
	file: string | null;
	/** The rule option `root`, when a tool was told where the repository starts. */
	root: string | null;
	/** The shared index path, when one was named (`false` when it was turned off). */
	indexPath: string | false | null;
	/** The first report path a tool was told to write. */
	exportPath: string | null;
	/** Every ignore glob the config states, deduplicated, in config order. */
	ignores: string[];
	tools: Partial<Record<MdCodeToolName, { [key: string]: unknown }>>;
};

/** The settings of a project that has no config: nothing named, nothing ignored. */
const NO_SETTINGS: MdCodeSettings = { file: null, root: null, indexPath: null, exportPath: null, ignores: [], tools: {} };

const isPlainObject = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** The config file for `root`, or `null` when the project has none. */
const findEslintConfig = (args: { root: string; names?: readonly string[] }): string | null => {
	for (const name of args.names ?? CONFIG_FILES) {
		const file = path.resolve(args.root, name);
		if (fs.existsSync(file)) return file;
	}

	return null;
};

/** Node refusing to `require` an ES module; the one refusal that means "import it". */
const needsImport = (error: unknown): boolean =>
	error instanceof Error && ((error as { code?: string }).code === "ERR_REQUIRE_ESM" || /Cannot use import statement|Unexpected token 'export'/.test(error.message));

// A `.cjs` file is CommonJS by definition, a `.js` one follows the nearest manifest and
// may be either, and a `.mjs` one is ESM that `require` cannot take. So: `require` first
// (a `module.exports = [...]` config is written for it), `import()` when Node refuses.
// The import is `file://`-URL'd because on Windows a bare `C:\…` is not a specifier.
const importConfig = async (file: string): Promise<unknown> => {
	if (path.extname(file) !== ".mjs") {
		try {
			return createRequire(file)(file);
		} catch (error) {
			if (!needsImport(error)) throw error;
		}
	}
	const loaded = await import(pathToFileURL(file).href);

	// An ESM `export default [...]` and a CommonJS module under `require(esm)` both arrive
	// one level in.
	return "default" in loaded ? loaded.default : loaded;
};

/** The blocks of a config value: an array as it is, a single block or a default export as one. */
const blocksOf = (value: unknown): ConfigBlock[] => {
	const own = isPlainObject(value) && "default" in value && !("rules" in value) && !("ignores" in value) ? value.default : value;
	if (Array.isArray(own)) return own.flat(Infinity).filter(isPlainObject);

	return isPlainObject(own) ? [own] : [];
};

/** The `ignores` of the exported array itself — the list ESLint treats as global. */
const globalIgnores = (value: unknown): unknown[] => {
	const own = isPlainObject(value) && "default" in value ? value.default : value;

	if (!Array.isArray(own)) return [];
	const list = (own as unknown as { ignores?: unknown }).ignores;

	return Array.isArray(list) ? list : [];
};

/**
 * The config at `root` (or at `file`), or `null` when the project has none.
 *
 * Throws when the file is there but cannot be loaded: a config that does not run is a
 * fact about the project, not a file to quietly skip.
 */
const readEslintConfig = async (args: { root: string; file?: string }): Promise<LoadedEslintConfig | null> => {
	const file = args.file ?? findEslintConfig({ root: args.root });
	if (file === null) return null;
	const value = await importConfig(path.resolve(args.root, file));
	const blocks = blocksOf(value);
	const ignores: string[] = [];
	const add = (list: unknown[]): void => {
		for (const item of list) if (typeof item === "string" && !ignores.includes(item)) ignores.push(item);
	};
	add(globalIgnores(value));
	for (const block of blocks) {
		// `files` is what makes an ignore list SCOPED; a block that names none applies to the
		// whole config, so its list is global too.
		if (!("files" in block) && Array.isArray(block.ignores)) add(block.ignores);
	}

	return { file: path.resolve(args.root, file), blocks, ignores };
};

/** The options a rule entry carries: `["error", {...}]`, or the object on its own. */
const optionsOf = (entry: unknown): { [key: string]: unknown } | null => {
	if (Array.isArray(entry)) return isPlainObject(entry[1]) ? entry[1] : null;

	return isPlainObject(entry) ? entry : null;
};

const toolOf = (ruleId: string): MdCodeToolName | null => {
	for (const [pattern, tool] of TOOL_OF) if (pattern.test(ruleId)) return tool;

	return null;
};

/** The `md-code` settings a loaded config states; `NO_SETTINGS` for `null`. */
const mdCodeSettings = (config: LoadedEslintConfig | null): MdCodeSettings => {
	if (config === null) return { ...NO_SETTINGS, ignores: [], tools: {} };
	const settings: MdCodeSettings = { ...NO_SETTINGS, file: config.file, ignores: [...config.ignores], tools: {} };
	for (const block of config.blocks) {
		const rules = block.rules;
		if (!isPlainObject(rules)) continue;
		for (const [ruleId, entry] of Object.entries(rules)) {
			const tool = toolOf(ruleId);
			const options = optionsOf(entry);
			if (tool === null || options === null) continue;
			// Two blocks for one tool (a repository that adds a block of its own) are one set
			// of settings: the later block wins a key the earlier one also set.
			settings.tools[tool] = { ...settings.tools[tool], ...options };
		}
	}
	// The shared keys: the first tool that names one. `products.configure` gives all three
	// uniqueness tools the same `root`/`indexPath`, and `fa.configs.with` gives the
	// architecture rule the same index — so the order only matters for a config that
	// deliberately makes the tools disagree.
	for (const tool of ["utils", "entities", "components", "fa"] as const) {
		const options = settings.tools[tool];
		if (options === undefined) continue;
		if (settings.root === null && typeof options.root === "string") settings.root = options.root;
		if (settings.indexPath === null && (typeof options.indexPath === "string" || options.indexPath === false)) settings.indexPath = options.indexPath;
		if (settings.exportPath === null && typeof options.exportPath === "string" && options.exportPath.length > 0) settings.exportPath = options.exportPath;
	}

	return settings;
};

/** `readEslintConfig` + `mdCodeSettings`, the call a CLI makes. */
const readMdCodeSettings = async (args: { root: string; file?: string }): Promise<MdCodeSettings> => mdCodeSettings(await readEslintConfig(args));

export {
	CONFIG_FILES,
	findEslintConfig,
	importConfig,
	mdCodeSettings,
	readEslintConfig,
	readMdCodeSettings,
	NO_SETTINGS as noMdCodeSettings,
};
export type { ConfigBlock, LoadedEslintConfig, MdCodeSettings, MdCodeToolName };
