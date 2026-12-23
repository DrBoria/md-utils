// packages/utils/tests/normalize/ast/entity-occurrence.test.ts — the entity codec's
// occurrence rule: one file can declare the SAME name twice (two
// `const fetchOptions = { … }`); the default call normalizes the FIRST
// declaration, the occurrence index and the 0-based start-line pin select the
// second one's OWN start line and members. Lines are 0-based, like TypeScript's.

import { describe, expect, it } from "vitest";

import { entityToCanonicalShape } from "@md-code/utils/normalize/ast";

describe("entityToCanonicalShape: duplicate declarations of one name", () => {
	const duplicateSource = [
		`const fetchOptions: Record<string, string> = {`, // 0
		`\tmethod: "GET",`, // 1
		`\theaders: { "x-trace": "0" },`, // 2
		`};`, // 3
		``, // 4
		`function send() { return fetchOptions.method; }`, // 5
		`const other: number = 1;`, // 6
		``, // 7
		`const fetchOptions: Record<string, string> = {`, // 8
		`\tmethod: "POST",`, // 9
		`\theaders: { "x-trace": "1" },`, // 10
		`\tretries: 3,`, // 11
		`};`, // 12
	].join("\n");

	it("default call normalizes the first declaration", () => {
		const result = entityToCanonicalShape(duplicateSource, "fetchOptions", "probe.ts");
		expect(result.canonical).not.toBeNull();
		expect(result.canonical?.lineStart).toBe(0);
		expect(result.canonical?.members.map((member) => member.name)).toEqual(["method", "headers"]);
	});

	it("an out-of-range occurrence index returns no entity", () => {
		const result = entityToCanonicalShape(duplicateSource, "fetchOptions", "probe.ts", { occurrence: 9 });
		expect(result.canonical).toBeNull();
	});

	it("occurrence index 1 selects the second declaration", () => {
		const result = entityToCanonicalShape(duplicateSource, "fetchOptions", "probe.ts", { occurrence: 1 });
		expect(result.canonical).not.toBeNull();
		expect(result.canonical?.lineStart).toBe(8);
		expect(result.canonical?.members.map((member) => member.name)).toEqual(["method", "headers", "retries"]);
		const method = result.canonical?.members.find((member) => member.name === "method");
		expect(method?.line).toBe(9);
	});

	it("the line pin selects the occurrence whose start line it is", () => {
		const first = entityToCanonicalShape(duplicateSource, "fetchOptions", "probe.ts", { lineStart: 0 });
		const second = entityToCanonicalShape(duplicateSource, "fetchOptions", "probe.ts", { lineStart: 8 });
		expect(first.canonical?.lineStart).toBe(0);
		expect(second.canonical?.lineStart).toBe(8);
		expect(second.canonical?.members.map((member) => member.name)).toEqual(["method", "headers", "retries"]);
		// Every own member of the second declaration lies INSIDE its own lines —
		// no member of the first declaration leaked in, no place was borrowed from
		// the first one.
		for (const member of second.canonical?.members ?? []) {
			expect(member.line).toBeGreaterThanOrEqual(9);
			expect(member.line).toBeLessThanOrEqual(11);
		}
	});

	it("members of the second occurrence carry its own lines, not the first's", () => {
		const second = entityToCanonicalShape(duplicateSource, "fetchOptions", "probe.ts", { occurrence: 1 });
		const secondMethod = second.canonical?.members.find((member) => member.name === "method");
		const firstMethod = entityToCanonicalShape(duplicateSource, "fetchOptions", "probe.ts")
			.canonical?.members.find((member) => member.name === "method");
		expect(secondMethod?.line).not.toBe(firstMethod?.line);
	});
});