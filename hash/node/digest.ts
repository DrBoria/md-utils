// NODE-ONLY. A text's SHA-256, in hex, cut to as many characters as the caller
// keeps. The width is an argument because it is the caller's storage decision —
// a per-row hash and a printed fingerprint need different widths — and this
// module has no business choosing one.
import * as crypto from "node:crypto";

const digest = (text: string, chars: number): string => crypto.createHash("sha256").update(text).digest("hex").slice(0, chars);

export { digest };
