// packages/utils/normalize/css/value-closeness.ts — closeness of two CSS values:
// numeric lengths, colours and box shadows.

/**
 * 1 − |a − b| / max(|a|, |b|): the numeric closeness of two values.
 *
 * A signed CSS value (`margin-bottom: -2px` against `2px`) makes `|a − b|` exceed
 * the top, so the raw formula goes below 0 — an observation the engine cannot
 * hold (`x` of a scored observation must stay in [0, 1], §5.0). The closeness is
 * therefore of the SIGNED values: a pair on opposite sides of zero has no
 * comparable magnitude and answers `0` (the mismatch it already carries), never
 * a negative number.
 */
const numericCloseness = (a: number, b: number): number => {
	const top = Math.max(Math.abs(a), Math.abs(b));
	if (top === 0) return 1;

	const closeness = 1 - Math.abs(a - b) / top;

	return closeness < 0 ? 0 : closeness;
};

/**
 * The colour channels, one entry per RGB byte (`#rrggbb` or the `#rrggbb` part of
 * `#rrggbbaa`). The alpha byte does not enter the colour closeness — it is compared
 * on its own in the shadow.
 */
const channelsOf = (hex: string): readonly number[] => {
	const body = hex.replace(/^#/, "").slice(0, 6);
	const out: number[] = [];
	for (let index = 0; index + 2 <= body.length; index += 2) {
		const parsed = Number.parseInt(body.slice(index, index + 2), 16);
		out.push(Number.isNaN(parsed) ? 0 : parsed);
	}

	return out;
};

/** The colour closeness per RGB channel: 1 − mean |Δ| / 255. */
const colorCloseness = (a: string, b: string): number => {
	const left = channelsOf(a);
	const right = channelsOf(b);
	const shared = Math.min(left.length, right.length);
	if (shared === 0) return 0;
	let total = 0;
	for (let index = 0; index < shared; index += 1) {
		total += Math.abs((left[index] ?? 0) - (right[index] ?? 0));
	}

	return 1 - total / (shared * 255);
};

/**
 * The x, y and blur numbers of one shadow value, as written (`0 1px 3px #…`).
 * A CSS shadow length is unitless when it is zero (`0 1px 3px`) and `px` when it
 * is not: the number of the first three lengths answers, whatever unit the
 * writer used.
 */
const shadowNumbersOf = (raw: string): readonly number[] | null => {
	const numbers: number[] = [];
	for (const token of raw.split(/\s+/)) {
		const match = /^(-?\d*\.?\d*)(px)?/.exec(token);
		if (match === null || match[1] === undefined || match[1] === "") return null;
		const value = Number(match[1]);
		if (!Number.isFinite(value)) return null;
		numbers.push(value);
		if (numbers.length === 3) return numbers;
	}

	return null;
};

/** The alpha byte of an `#rrggbbaa` hex (0..255), or 255 when the hex carries none. */
const alphaByteOf = (hex: string): number => (hex.length >= 9 ? Number.parseInt(hex.slice(7, 9), 16) : 255);

/**
 * The five components of the shadow pair (x, y, blur, colour, alpha), mean = the
 * shadow closeness: the three lengths are numeric closenesses, the colour is the
 * RGB closeness of the `#rrggbb` part, the alpha is the numeric closeness of the
 * `#rrggbbaa` alpha byte. `0 1px 3px #00000020` vs `0 1px 2px #00000018` →
 * (1 + 1 + 0.666667 + 1 + 0.75) / 5 = 0.883333.
 */
const shadowCloseness = (a: string, b: string): number | null => {
	const aNums = shadowNumbersOf(a);
	const bNums = shadowNumbersOf(b);
	const aHash = a.indexOf("#");
	const bHash = b.indexOf("#");
	if (aNums === null || bNums === null || aHash === -1 || bHash === -1) return null;
	const aHex = a.slice(aHash);
	const bHex = b.slice(bHash);

	return (
		numericCloseness(aNums[0] ?? 0, bNums[0] ?? 0) +
		numericCloseness(aNums[1] ?? 0, bNums[1] ?? 0) +
		numericCloseness(aNums[2] ?? 0, bNums[2] ?? 0) +
		colorCloseness(aHex.slice(0, 7), bHex.slice(0, 7)) +
		numericCloseness(alphaByteOf(aHex), alphaByteOf(bHex))
	) / 5;
};

export { colorCloseness, numericCloseness, shadowCloseness };
