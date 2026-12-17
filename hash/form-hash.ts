"use strict";

// A normalized form's fingerprint: the canonical spelling of the form's data, digested.
// The form is a product-private shape (`unknown` to the shared layers); the hash
// depends only on the form's DATA — not on how its keys were ordered, not on
// surrounding comments, not on the shape of the object that carried it. A pure
// function of the form's own JSON.
//
// §5.4: «считается form_hash (utils/hash/, правка комментариев не меняет хеш…)».
// The `stableJson` spelling orders keys and drops `undefined`; a non-JSON form
// is spelled through `JSON.stringify`'s own rules (circular refs and functions
// are dropped), so the hash is stable for anything a normalizer could answer.

import type { DigestFn } from "./json-hash";
import { digest } from "./node/digest";

const stableOf = (form: unknown): string => {
    try {
        const text = JSON.stringify(form, (_key, value: unknown) => {
            if (value === undefined) return undefined;
            if (typeof value === "function") return undefined;
            if (typeof value === "object" && value !== null) {
                const entries = Object.entries(value as Record<string, unknown>)
                    .filter(([, entry]) => entry !== undefined)
                    .sort(([left], [right]) => left.localeCompare(right));

                return Object.fromEntries(entries);
            }

            return value;
        });

        return text === undefined ? "null" : text;
    } catch {
        return String(form);
    }
};

/** A form's fingerprint: its stable spelling, digested to `chars` hex characters. */
const formHash = (form: unknown, chars: number, digestFn: DigestFn = digest): string =>
    digestFn(stableOf(form), chars);

export { formHash };
