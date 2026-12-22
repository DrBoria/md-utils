// packages/utils/hash/layer-hash.ts (100% stateless)
import { createHash } from "node:crypto";

export const canonicalJson = (value: unknown): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
};

export const blake2b64 = (input: string): bigint =>
  createHash("blake2b512").update(input, "utf8").digest().subarray(0, 8).readBigUInt64BE(0);

/** One product's contribution to the shared L1 (normalization) payload (§3.1). */
export interface NormalizeLayerPayload {
  readonly normalizeVersion: number;
  readonly framework: string;
  readonly capabilities: readonly string[];
}

/** Shared L1 (normalization) layer: one hash per run, no namespace. */
export const hashNormalizeLayer = (payload: unknown): bigint =>
  blake2b64(`l1-normalize:${canonicalJson(payload)}`);

/**
 * The shared L1 hash over EVERY active product's payload. Each product's
 * version is part of the input on its own: raising one product's
 * normalizeVersion changes the hash even when another product's version is
 * already higher. Order-independent (the canonical JSON is sorted).
 */
export const hashNormalizeLayers = (payloads: readonly NormalizeLayerPayload[]): bigint =>
  blake2b64(
    `l1-normalize:${canonicalJson([...payloads].map((payload) => canonicalJson(payload)).sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)))}`,
  );

/**
 * The union of the active products' L1 payloads: the highest normalizeVersion,
 * the first product's framework (§1.6 — the single project framework) and the
 * sorted union of every product's capabilities. It describes the run, it does
 * NOT identify it — the identity is `hashNormalizeLayers` over each payload.
 * Pure and stateless; the order of the payloads does not change the result
 * unless their frameworks disagree.
 */
export const mergeNormalizeLayers = (
  payloads: readonly NormalizeLayerPayload[],
): NormalizeLayerPayload => {
  const first = payloads[0];
  if (first === undefined) {
    throw new Error("mergeNormalizeLayers: at least one payload is required");
  }
  let normalizeVersion = first.normalizeVersion;
  const capabilities = new Set<string>();
  for (const payload of payloads) {
    if (payload.normalizeVersion > normalizeVersion) normalizeVersion = payload.normalizeVersion;
    for (const capability of payload.capabilities) capabilities.add(capability);
  }
  return {
    normalizeVersion,
    framework: first.framework,
    capabilities: Array.from(capabilities).sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)),
  };
};

export const hashConfigLayer = (namespace: string, layerTag: string, payload: unknown): bigint =>
  blake2b64(`${namespace}:${layerTag}:${canonicalJson(payload)}`);
