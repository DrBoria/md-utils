"use strict";

// THE FOUR CONFIGURATION HASHES of section 5.1 of the architecture.
//
// A cached answer is valid only for the exact configuration it was computed
// under, and each layer of the pipeline owns its own inputs:
//
//   · `filterConfigHash`    — the filter's options (the canon folders, the pairs
//                             declared known duplicates);
//   · `matcherConfigHash`   — the options that change the RAW metric a matcher
//                             produces (members a comparison ignores), never the
//                             weights that turn it into a verdict;
//   · `decisionConfigHash`  — the weights, the evidence rubric's parameters
//                             (alpha, beta, m, penalty exponent, decay), the
//                             error/warn thresholds and `MIN_EVIDENCE_PIECES`;
//   · `faYamlHash`          — the architecture file's own bytes.
//
// A hash is the canonical spelling of the inputs, digested: key order cannot
// change it, and a value the caller did not state is not part of it. Nothing is
// stored here — the SQLite `run_meta` table is a later batch; this module only
// answers the four strings.

import { hashJson } from "./json-hash";
import { digest } from "./node/digest";
import type { Json } from "./value";

/** A configuration's fingerprint: its canonical JSON, digested. */
const configHash = (value: Json, chars = 16): string => hashJson(value, chars, digest);

/** The filter's inputs: the canon folders and every pair declared known. */
export const filterConfigHash = (value: Json, chars?: number): string => configHash(value, chars);

/** The matcher's inputs: only the options that change the raw metric. */
export const matcherConfigHash = (value: Json, chars?: number): string => configHash(value, chars);

/** The decision's inputs: weights, the evidence rubric, the thresholds, MIN_EVIDENCE_PIECES. */
export const decisionConfigHash = (value: Json, chars?: number): string => configHash(value, chars);

/** The architecture file's fingerprint: its own text, digested. */
export const faYamlHash = (text: string, chars = 16): string => digest(String(text), chars);

export { configHash };
