// packages/utils/normalize/runtime.ts (stateless, 0 dependencies on ESLint/DB)
//
// The module-independent package loader of the normalizers (§1.2, level 1): a
// codec reaches its language dependencies (`typescript`, the CSS grammar
// `css-tree`) lazily, at the first piece a caller asks to normalize, and the load
// must behave the same in EVERY host that runs the built dist. Two hosts matter:
// the ESM module the vite dist emits, loaded through `require()` from a
// CommonJS consumer (the plugin and the products), and a CommonJS *typecheck* of
// the sources — a consumer compiles with `--module CommonJS`, where the ESM
// meta-property is a syntax error (TS1343).
//
// The ESM meta-property is the natural anchor of a module, but naming it here
// would break that typecheck, so the loader does not name it. A module can still
// name its OWN file without it: with `Error.prepareStackTrace` installed, every
// stack frame carries `getFileName()`, and the first frame of an error created
// inside this module is this module's own file — the same location the
// meta-property would carry. `createRequire` of that location resolves a package
// from the tree the running module lives in, exactly where the meta-property
// version resolved it.

import { createRequire } from "node:module";

/** The require built from this module's own location, on first use. */
let requireModule: ((specifier: string) => unknown) | null = null;

/**
 * The location of THIS running module, without naming the ESM meta-property: the
 * first stack frame that names a file. The error is created inside this module, so that frame
 * is this module's own file (a `file://` URL in an ESM module, a path in a
 * CommonJS one). Throws when the runtime names no frame at all.
 */
const ownModuleLocation = (): string => {
	const previous = Error.prepareStackTrace;
	let captured: NodeJS.CallSite[] | undefined;
	Error.prepareStackTrace = (_error, sites: NodeJS.CallSite[]) => {
		captured = sites;
		return sites;
	};
	try {
		const error = new Error();
		void error.stack; // The installed hook runs while the stack is read; `captured` fills here.
		const sites = captured;
		if (Array.isArray(sites)) {
			for (const site of sites) {
				const name = site.getFileName();
				if (name !== undefined && name !== "") return name;
			}
		}
		throw new Error("normalize/runtime: the runtime named no file for this module");
	} finally {
		Error.prepareStackTrace = previous;
	}
};

/**
 * Load one package synchronously from the tree that contains this module. The
 * language a codec asks of is loaded only when a piece is really normalized; the
 * package instance itself is cached by the runtime's own module cache. `<T>` is
 * the slice of the package the caller reads (the codec declares it); the runtime
 * value is whatever the package exports.
 */
export const loadRuntimeModule = <T>(specifier: string): T => {
	if (requireModule === null) requireModule = createRequire(ownModuleLocation());
	return requireModule(specifier) as T;
};
