// ── COUNTING BY KEY, SAFE AGAINST PROTOTYPE NAMES ─────────────────────────
//
// A counter is a null-prototype record: a key coming from source code
// (`toString`, `constructor`, `__proto__`, …) is an ordinary own property and
// can never read or mutate `Object.prototype`. Domain-blind — it knows nothing
// about what the key means.

/** A null-prototype multiset of string keys with non-negative counts. */
export type Counter = Record<string, number>;

/** A read-only view of a counter. */
export type ReadonlyCounter = Readonly<Record<string, number>>;

/** Create an empty counter: no prototype, so any string is an ordinary own key. */
export const createCounter = (): Counter => Object.create(null) as Counter;

/** How many times `key` was counted; `0` when it is not an own key. */
export const countOf = (counter: ReadonlyCounter, key: string): number =>
	Object.hasOwn(counter, key) ? (counter[key] ?? 0) : 0;

/** Add one occurrence of `key`. */
export const bump = (counter: Counter, key: string): void => {
	counter[key] = countOf(counter, key) + 1;
};

/** The own key/count pairs of the counter, in the object's key order. */
export const entriesOf = (counter: ReadonlyCounter): readonly (readonly [string, number])[] =>
	Object.keys(counter).map((key) => [key, countOf(counter, key)] as const);
