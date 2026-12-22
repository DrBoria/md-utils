// Working with lists: counting by a key, removing repeats in order, taking a page,
// and holding two sets of strings against each other.

export { countBy } from "./countBy";
export type { CountedValue } from "./countBy";
export { bump, countOf, createCounter, entriesOf } from "./counter";
export type { Counter, ReadonlyCounter } from "./counter";
export { diffSets } from "./diff-sets";
export type { SetDifference } from "./diff-sets";
export { jaccard } from "./jaccard";
export { createLookup, lookupOf, setLookup } from "./lookup";
export type { Lookup } from "./lookup";
export { uniqueSorted } from "./uniqueSorted";
export { page, withPagination } from "./page";
