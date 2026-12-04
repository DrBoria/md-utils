// The JSON a hash in this category accepts: what `JSON.stringify` can spell and
// what `stableJson` can order — no functions, no `undefined`, no dates.
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

// The name this type had while the hashes lived in one `fingerprint` module,
// kept for the callers that import it under that name.
type FingerprintJson = Json;

export type { FingerprintJson, Json };
