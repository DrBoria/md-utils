// packages/utils/tests/normalize/ast/function-occurrence.test.ts — the same
// occurrence rule on the function codec: `findFunction` inside
// `tsFunctionToCanonicalIr` returned the FIRST function that carries the name, so
// two `function calc(…)` in one file normalized both records to the first one.
// The line pin and occurrence index select the right declaration; the default
// stays first-match. Lines are 0-based, like TypeScript's.

import { describe, expect, it } from "vitest";

import { tsFunctionToCanonicalIr } from "@md-code/utils/normalize/ast";

describe("tsFunctionToCanonicalIr: duplicate declarations of one name", () => {
	const duplicateSource = [
		`function calc(a: number): number {`, // 0
		`\treturn a * 2;`, // 1
		`}`, // 2
		``, // 3
		`const other: number = 1;`, // 4
		``, // 5
		`function calc(a: number): number {`, // 6
		`\treturn a + 100;`, // 7
		`}`, // 8
	].join("\n");

	it("default call normalizes the first declaration", () => {
		const result = tsFunctionToCanonicalIr(duplicateSource, "probe.ts", "calc");
		expect(result.canonical).not.toBeNull();
		expect(result.diagnostics).toEqual([]);
	});

	it("the line pin selects the second declaration", () => {
		const first = tsFunctionToCanonicalIr(duplicateSource, "probe.ts", "calc");
		const second = tsFunctionToCanonicalIr(duplicateSource, "probe.ts", "calc", { lineStart: 6 });
		expect(first.canonical).not.toBeNull();
		expect(second.canonical).not.toBeNull();
		expect(first.canonical).not.toEqual(second.canonical);
	});

	it("occurrence index 1 selects the second declaration", () => {
		const first = tsFunctionToCanonicalIr(duplicateSource, "probe.ts", "calc");
		const second = tsFunctionToCanonicalIr(duplicateSource, "probe.ts", "calc", { occurrence: 1 });
		expect(first.canonical).not.toBeNull();
		expect(second.canonical).not.toBeNull();
		expect(first.canonical).not.toEqual(second.canonical);
	});
});