// The canonical spelling of a JSON value: sorted keys, no `undefined` keys, no
// whitespace. Two runs of the same config spell the same string however the
// options object was built, so the hash of it is the same too.
import type { Json } from "./value";

const stableJson = (value: Json): string => {
	if (value === null || typeof value !== "object") return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
	const keys = Object.keys(value)
		.filter((key) => value[key] !== undefined)
		.sort();

	return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
};

export { stableJson };
