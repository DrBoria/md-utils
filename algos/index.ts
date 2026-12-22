// ── ALGORITHMS — SMALL, PURE, DOMAIN-BLIND BUILDING BLOCKS ──────────────────
//
// Index handles, co-occurrence walks and classes: the machinery a blocking step
// needs, with no vocabulary of any particular corpus in it. Everything here
// is deterministic, allocation-light and free of `node:` imports, so the same
// code runs in a browser bundle, in a test and in a scan.
//
//   hash32              string → stable 32-bit handle (FNV-1a)
//   createInvertedIndex feature → ids, and the co-occurrence walk over it
//   createUnionFind     dense-id equivalence classes
//   componentsOf        connected components of an undirected edge list
//   hubOf               the best-connected node of one component
//   groupsOf            edges + a minimum size → member groups, each with its anchor
//   createPairTable     "are these two labels the same?" as one lookup
//
// What is deliberately NOT here: any similarity threshold, any scoring, any
// probabilistic sketch. A caller that has to reproduce an exact answer keeps its
// exactness; a MinHash/LSH shortlist would quietly change it.

export { hash32 } from "./hash";
export { createInvertedIndex } from "./inverted-index";
export type { InvertedIndex, CooccurrenceVisitor } from "./inverted-index";
export { createUnionFind } from "./union-find";
export { classesOf } from "./classes";
export type { EquivalenceClass, MatchedPair } from "./classes";
export { componentsOf, groupsOf, hubOf } from "./groups";
export type { Edge, MemberGroup, NodeOrder, PairEdge } from "./groups";
export { createPairTable } from "./pair-table";
export type { PairTable } from "./pair-table";
export { partitionTopologicalBatches } from "./partition-topological-batches";
export { lcsLength, lcsSimilarity } from "./lcs";
