// packages/utils/tests/normalize/ast/entity-place.test.ts — the entity codec's
// place rule (§5.0, "Элемент вне записи"): a member whose declaration lies outside
// the record's own lines takes the record's first line; a member inside its
// record keeps its own line. Lines are 0-based, like TypeScript's.

import { describe, expect, it } from "vitest";

import { entityToCanonicalShape } from "@md-code/utils/normalize/ast";

describe("entityToCanonicalShape: member places", () => {
	it("clamps a spread member declared outside the record to the record's line", () => {
		const source = [
			"interface Props {",
			"  a: string;",
			"  b: number;",
			"  c: boolean;",
			"}",
			"",
			"declare const prev: Props;",
			"const updated: Props = { ...prev };",
		].join("\n");
		const result = entityToCanonicalShape(source, "updated");
		const members = result.canonical?.members ?? [];
		expect(members.map((member) => member.name)).toEqual(["a", "b", "c"]);
		expect(members.every((member) => member.line === 7)).toBe(true);
		expect(members.every((member) => member.origin.line === 7)).toBe(true);
	});

	it("keeps an object literal member's own line inside the record", () => {
		const source = [
			"const p = {",
			"  a: 1,",
			"  b: 2,",
			"};",
		].join("\n");
		const result = entityToCanonicalShape(source, "p");
		const member = result.canonical?.members.find((entry) => entry.name === "b");
		expect(member?.line).toBe(2);
		expect(member?.origin.line).toBe(2);
	});

	it("keeps an interface member's own line", () => {
		const source = [
			"interface I {",
			"  x: string;",
			"}",
		].join("\n");
		const result = entityToCanonicalShape(source, "I");
		const member = result.canonical?.members.find((entry) => entry.name === "x");
		expect(member?.line).toBe(1);
		expect(member?.origin.line).toBe(1);
	});
});
