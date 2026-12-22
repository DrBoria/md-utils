// packages/utils/tests/normalize/ast/entity-alias-type.test.ts — the entity
// codec reads a member's type through the checker: `_Opt<string>` and
// `string | undefined` print the same type text (§2.6, §5.0).

import { describe, expect, it } from "vitest";

import { entityToCanonicalShape } from "@md-code/utils/normalize/ast";

const SOURCE = [
	"type _Opt<T> = T | undefined;",
	"type _R<T> = Record<string, T>;",
	"interface A {",
	"  abs?: string;",
	"  rel: string;",
	"}",
	"interface B {",
	"  abs: _Opt<string>;",
	"  rel: string;",
	"  aliases: _R<string>;",
	"}",
].join("\n");

const memberTypes = (name: string): ReadonlyMap<string, string> => {
	const result = entityToCanonicalShape(SOURCE, name);
	const members = result.canonical?.members ?? [];
	return new Map(
		members.map((member) => [
			member.name,
			member.kind === "method" ? member.returnType : member.type,
		]),
	);
};

describe("entityToCanonicalShape: resolved member types", () => {
	const left = memberTypes("A");
	const right = memberTypes("B");

	it("prints the same type for `string` and `_Opt<string>`", () => {
		expect(left.get("abs")).toBeDefined();
		expect(left.get("abs")).toBe(right.get("abs"));
	});

	it("resolves aliases instead of printing their names", () => {
		const types = [...Array.from(left.values()), ...Array.from(right.values())];
		expect(types.some((type) => type.includes("_Opt") || type.includes("_R"))).toBe(false);
	});
});
