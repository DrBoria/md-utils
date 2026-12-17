// IMPORT ALIASES AS PATH MAPPINGS. A project may declare aliases outside its
// tsconfig (Biome-style): a bare import name and the folder it stands for. This
// module turns that list — and the `paths` a tsconfig already holds — into ONE
// table of pattern → candidate folders, spelled against the folder they are read
// from. Pure: data in, data out; no disk, no parser.
import { isAbsolute, join } from "node:path";

/** One alias as a project declares it: the bare name and the folder it stands for. */
export type ImportAlias = { readonly name: string; readonly location: string };

/** Pattern → candidate folders, the shape both a tsconfig and a resolver read. */
export type PathMappings = Record<string, string[]>;

/** The part of a tsconfig this module reads: where its `paths` are anchored. */
export type TsconfigPaths = {
	readonly baseUrl?: string | null;
	readonly paths?: Readonly<Record<string, readonly string[]>> | null;
};

// A location whose last segment is an entry file of a script or a module
// (`index.ts`, `x.mjs`, `y.d.ts`).
const ENTRY_FILE = /\.[cm]?[jt]sx?$/;

// The folder a location names: the location itself when it IS a folder, the entry
// file's own folder when it names a file — `index.ts/*` names a folder that
// cannot exist, so a file alias's subpaths go through its directory. The file test
// runs on the path with `/` separators; a folder is handed back as spelled.
const folderOf = (location: string): string => {
	const plain = location.replace(/\\/g, "/");

	return ENTRY_FILE.test(plain) ? plain.replace(/\/[^/]*$/, "") : location;
};

/** The location as an absolute folder: the caller's own spelling when it already is one. */
const absoluteFolder = (location: string, root: string): string => (isAbsolute(location) ? location : join(root, location));

/**
 * The `paths` an alias list stands for: `key` → the folder, `key/*` → what is
 * under it. A location may sit outside the root; it is resolved against `root`
 * all the same, so a folder above the root works without a second shape.
 */
export const aliasMappings = (aliases: readonly ImportAlias[], root: string): PathMappings => {
	const mappings: PathMappings = {};
	for (const alias of aliases) {
		const key = alias.name.trim();
		const location = alias.location.trim().replace(/[\\/]+$/, "");
		if (!key || !location) continue;
		const folder = absoluteFolder(location, root);
		mappings[key] = [folder];
		mappings[`${key}/*`] = [`${folderOf(folder)}/*`];
	}

	return mappings;
};

/**
 * The `paths` a tsconfig holds, each target absolute: against its `baseUrl` when
 * it declares one, against the folder the config sits in otherwise. An empty
 * config, or one without `paths`, has no mapping at all.
 */
export const tsconfigMappings = (tsconfig: TsconfigPaths | null | undefined, configDir: string): PathMappings => {
	const patterns = tsconfig?.paths;
	if (patterns === null || patterns === undefined) return {};
	const declaredBase = tsconfig?.baseUrl;
	const base = typeof declaredBase === "string" && declaredBase !== "" ? absoluteFolder(declaredBase, configDir) : configDir;
	const mappings: PathMappings = {};
	for (const [pattern, targets] of Object.entries(patterns)) mappings[pattern] = targets.map((target) => absoluteFolder(target, base));

	return mappings;
};

/**
 * One mapping table from two: the pattern a caller already holds keeps its own
 * candidates first, a foreign pattern is appended, and a repeated target is kept
 * once. A resolver then takes the first target that names an existing file, so
 * no mapping silently shadows another.
 */
export const mergeMappings = (own: PathMappings, extra: PathMappings): PathMappings => {
	const merged: PathMappings = { ...own };
	for (const [pattern, targets] of Object.entries(extra)) {
		const seen = merged[pattern];
		merged[pattern] = seen === undefined ? [...targets] : [...seen, ...targets.filter((target) => !seen.includes(target))];
	}

	return merged;
};

/** What {@link pathMappingsOf} is asked: the two sources of aliases and where they are anchored. */
export type PathMappingRequest = {
	/** Aliases the project declares outside TypeScript. */
	readonly aliases?: readonly ImportAlias[];
	/** The `paths` a tsconfig already holds, or `null` when there is no config. */
	readonly tsconfig?: TsconfigPaths | null;
	/** The root an alias location is resolved against. */
	readonly root: string;
	/** The folder a tsconfig sits in; defaults to the root. */
	readonly configDir?: string;
};

/**
 * Every mapping a project has: its tsconfig's `paths` first, then its own
 * aliases over them — an alias wins where both name one pattern. `null` and an
 * empty list are the same answer: no mapping from that source.
 */
export const pathMappingsOf = ({ aliases = [], tsconfig = null, root, configDir = root }: PathMappingRequest): PathMappings => {
	const configured = tsconfigMappings(tsconfig, configDir);
	const declared = aliasMappings(aliases, root);

	// The declared alias replaces the configured pattern of the same name; every
	// other configured pattern stays.
	return { ...configured, ...declared };
};
