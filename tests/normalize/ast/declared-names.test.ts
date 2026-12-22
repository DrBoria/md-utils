// packages/utils/tests/normalize/ast/declared-names.test.ts — the codec's
// name list (§5, «Шаг 2», the `signature` row). Every name the function
// declares or receives carries its origin, read from the declaration it
// belongs to: parameters, the body's bindings and nested functions. A
// destructuring pattern contributes its LOCAL bindings (`{ a, b: c, ...rest }`
// → `a`, `c`, `rest`; the key `b` is a property, not a name), each flagged
// `destructured: true`. The origins are 0-based, like TypeScript's.

import { describe, expect, it } from "vitest";

import { tsFunctionToCanonicalIr } from "@md-code/utils/normalize/ast";

describe("tsFunctionToCanonicalIr: names", () => {
	it("reads a destructured parameter's local bindings, not its keys", () => {
		const source = [
			"function f({ a, b: c, ...rest }) {",
			"  return [a, c, rest];",
			"}",
		].join("\n");
		const result = tsFunctionToCanonicalIr(source, "probe.ts", "f");
		const names = result.canonical?.names ?? [];
		expect(names.map((name) => name.name)).toEqual(["a", "c", "rest"]);
		expect(names.every((name) => name.kind === "param")).toBe(true);
		expect(names.every((name) => name.destructured)).toBe(true);
		// document order, 0-based lines: all three are written on line 0.
		expect(names.map((name) => name.origin.line)).toEqual([0, 0, 0]);
	});

	it("reads an array pattern's bindings, skipping the holes", () => {
		const result = tsFunctionToCanonicalIr(`function f([first, , third]) { return first + third; }`, "probe.ts", "f");
		const names = (result.canonical?.names ?? []).map((name) => name.name);
		expect(names).toEqual(["first", "third"]);
	});

	it("reads a destructured const as a local binding", () => {
		const source = [
			"function f(input) {",
			"  const { width, height: h } = input;",
			"  return width + h;",
			"}",
		].join("\n");
		const result = tsFunctionToCanonicalIr(source, "probe.ts", "f");
		const names = result.canonical?.names ?? [];
		expect(names.map((name) => name.name)).toEqual(["input", "width", "h"]);
		const bindings = names.filter((name) => name.kind === "var");
		expect(bindings.map((name) => name.origin.line)).toEqual([1, 1]);
		const [width, h] = bindings;
		expect(width?.destructured).toBe(true);
		expect(h?.destructured).toBe(true);
	});

	it("reads a plain declaration and a nested function's params and body", () => {
		const source = [
			"function outer(limit) {",
			"  const total = limit * 2;",
			"  function inner(step, { scale }) {",
			"    const local = step + scale;",
			"    return local;",
			"  }",
			"  return inner(total, {});",
			"}",
		].join("\n");
		const result = tsFunctionToCanonicalIr(source, "probe.ts", "outer");
		const names = result.canonical?.names ?? [];
		expect(names.map((name) => [name.kind, name.name])).toEqual([
			["param", "limit"],
			["var", "total"],
			["function", "inner"],
			["param", "step"],
			["param", "scale"],
			["var", "local"],
		]);
		const local = names.find((name) => name.name === "local");
		const inner = names.find((name) => name.name === "inner");
		expect(local?.origin.line).toBe(3);
		expect(inner?.origin.line).toBe(2);
		// the nested binding is flagged as coming from the inner scope's pattern.
		expect(names.find((name) => name.name === "scale")?.destructured).toBe(true);
	});
});
