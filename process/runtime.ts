// The two environment questions a caller asks, read from the process it runs in.
// The decisions themselves are pure (`./decide`); this module is the binding:
// `process.argv[1]` for the entry point, `process.env` for a flag.
//
// NO CACHING, NO IMPORT-TIME READ: the argument vector is read on every call, and
// nothing here touches `process.env` until it is asked.
import { isFlagOn } from "./decide";

/** An environment flag as a boolean: only the exact value `"1"` turns it on. */
export function envFlag(name: string): boolean {
	return isFlagOn(process.env[name]);
}
