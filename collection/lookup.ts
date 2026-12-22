// ── KEYED LOOKUP, SAFE AGAINST PROTOTYPE NAMES ────────────────────────────
//
// A lookup maps a key coming from source code to a value. It is a
// null-prototype record: `toString`, `constructor`, `__proto__` and friends are
// ordinary own keys and never resolve through `Object.prototype`. Domain-blind.

/** A null-prototype record used as a keyed lookup. */
export type Lookup<T> = Record<string, T>;

/** Create an empty lookup: no prototype, so any string is an ordinary own key. */
export const createLookup = <T>(): Lookup<T> => Object.create(null) as Lookup<T>;

/** Write `value` under `key`. */
export const setLookup = <T>(lookup: Lookup<T>, key: string, value: T): void => {
	lookup[key] = value;
};

/** The value under an OWN `key`, or `undefined` — never a prototype member. */
export const lookupOf = <T>(lookup: Readonly<Record<string, T>>, key: string): T | undefined =>
	Object.hasOwn(lookup, key) ? lookup[key] : undefined;
