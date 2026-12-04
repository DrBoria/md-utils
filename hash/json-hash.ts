// A fingerprint of any JSON-able value: config hashes, global inputs, tool state.
// The value is spelled canonically first, so key order does not reach the hash.
// The digest is an argument, so this module needs no crypto — the caller passes
// the Node implementation from `@md-code/utils/hash/node`.
import { stableJson } from "./canonical-json";
import type { Json } from "./value";

/** A text's hex digest, cut to `chars` characters; injected by the caller. */
export type DigestFn = (text: string, chars: number) => string;

const hashJson = (value: Json, chars: number, digest: DigestFn): string => digest(stableJson(value), chars);

export { hashJson };
