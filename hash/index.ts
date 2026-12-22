// The pure entry of `@md-code/utils/hash`: the layer-hash module of §3.2 and
// nothing else (the only layer-hash module in the package).
export { blake2b64, canonicalJson, hashConfigLayer, hashNormalizeLayer, mergeNormalizeLayers } from "./layer-hash";
export type { NormalizeLayerPayload } from "./layer-hash";
