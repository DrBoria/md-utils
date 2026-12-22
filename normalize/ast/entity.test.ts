// packages/utils/normalize/ast/entity.test.ts
//
// The entity normalizer's member list: what counts as a member of a shape.
// A type alias whose body is a union of string literals (a primitive, a literal,
// a tuple, an array) has NO members — the checker's answer for that body would be
// the primitive's prototype (52 `String.prototype` methods for a string union),
// not the entity's. Only a type alias to a type literal, a type reference that
// unfolds an `extends` chain, an interface, a class, an enum and an object-literal
// variable carry the members they declare.

import { describe, expect, it } from "vitest";

import { entityToCanonicalShape } from "./entity";

describe("entityToCanonicalShape: members", () => {
	it("string union type alias carries no members", () => {
		const result = entityToCanonicalShape(`export type TodoStatus = "completed" | "in-progress" | "pending";`, "TodoStatus", "probe.ts");
		expect(result.canonical).not.toBeNull();
		expect(result.canonical?.members).toHaveLength(0);
		expect(result.canonical?.extends).toEqual([]);
	});

	it("string union of provider names carries no members", () => {
		const result = entityToCanonicalShape(`export type EmbedderProvider = "openai" | "ollama" | "lmstudio";`, "EmbedderProvider", "probe.ts");
		expect(result.canonical?.members).toHaveLength(0);
	});

	it("primitive type alias carries no members", () => {
		const result = entityToCanonicalShape(`export type Id = string;`, "Id", "probe.ts");
		expect(result.canonical?.members).toHaveLength(0);
	});

	it("tuple type alias carries no members", () => {
		const result = entityToCanonicalShape(`export type Pair = [string, number];`, "Pair", "probe.ts");
		expect(result.canonical?.members).toHaveLength(0);
	});

	it("union of type literals carries no members", () => {
		const result = entityToCanonicalShape(`export type Mixed = { a: number } | { b: string };`, "Mixed", "probe.ts");
		expect(result.canonical?.members).toHaveLength(0);
	});

	it("interface keeps its declared members", () => {
		const result = entityToCanonicalShape(`export interface FileContext { readonly path: string; readonly size: number; toUrl(): string; }`, "FileContext", "probe.ts");
		expect(result.canonical?.members).toHaveLength(3);
		expect(result.canonical?.members.map((member) => member.name).sort()).toEqual(["path", "size", "toUrl"]);
	});

	it("type alias to a declared interface unfolds it (checker path)", () => {
		const result = entityToCanonicalShape(`interface _B { a: number } export type Alias = _B;`, "Alias", "probe.ts");
		expect(result.canonical?.members).toHaveLength(1);
		expect(result.canonical?.members[0]?.name).toBe("a");
	});

	it("type literal alias keeps its members", () => {
		const result = entityToCanonicalShape(`export type Literal = { a: number; b: string };`, "Literal", "probe.ts");
		expect(result.canonical?.members).toHaveLength(2);
	});

	it("enum keeps its members", () => {
		const result = entityToCanonicalShape(`export enum Color { Red, Green, Blue }`, "Color", "probe.ts");
		expect(result.canonical?.members).toHaveLength(3);
	});

	it("class keeps its members", () => {
		const result = entityToCanonicalShape(`export class Box { width = 0; height = 0; area(): number { return 0; } }`, "Box", "probe.ts");
		expect(result.canonical?.members).toHaveLength(3);
	});

	it("object literal variable keeps its members", () => {
		const result = entityToCanonicalShape(`export const config = { host: "localhost", port: 8080 };`, "config", "probe.ts");
		expect(result.canonical?.members).toHaveLength(2);
	});

	describe("the member boundary (a base outside the file is not unfolded)", () => {
		const cases: readonly {
			readonly name: string;
			readonly source: string;
			readonly entity: string;
			readonly expected: readonly { readonly name: string; readonly extendsName?: string }[];
			readonly extendsNames?: readonly string[];
		}[] = [
			{
				name: "an interface extending a library base keeps only its declared members",
				source: `interface WebComponentWithShadowRoot extends HTMLElement {\n\tshadowRoot: ShadowRoot | null\n}`,
				entity: "WebComponentWithShadowRoot",
				expected: [{ name: "shadowRoot" }],
				extendsNames: ["HTMLElement"],
			},
			{
				name: "a class extending a library base keeps only its declared members",
				source: `class MyEmitter extends EventEmitter {\n\tonx(): void {}\n}`,
				entity: "MyEmitter",
				expected: [{ name: "onx" }],
				extendsNames: ["EventEmitter"],
			},
			{
				name: "an annotated object literal keeps its own keys",
				source: `const signals: Record<number, string> = { 1: 'a', 2: 'b', 3: 'c' }`,
				entity: "signals",
				expected: [{ name: "1" }, { name: "2" }, { name: "3" }],
			},
			{
				name: "an index-signature object literal keeps its own keys",
				source: `const extensionToLanguage: { [key: string]: string } = { html: 'html', htm: 'html' }`,
				entity: "extensionToLanguage",
				expected: [{ name: "html" }, { name: "htm" }],
			},
			{
				name: "an enum keeps its members",
				source: `enum TelemetryEventName { TASK_CREATED, TASK_RESTARTED, TASK_DONE }`,
				entity: "TelemetryEventName",
				expected: [{ name: "TASK_CREATED" }, { name: "TASK_RESTARTED" }, { name: "TASK_DONE" }],
			},
			{
				name: "an interface extending a base in the SAME file unfolds it",
				source: `interface _B0 { a: number }\ninterface FileContext extends _B0 { b: string }`,
				entity: "FileContext",
				expected: [{ name: "a" }, { name: "b" }],
				extendsNames: ["_B0"],
			},
			{
				// An alias reached through a generic is not unfolded by the syntax yet;
				// the member list is empty today. Not this boundary's case.
				name: "an alias through a generic in the same file stays empty (not unfolded today)",
				source: `type _B0 = { a: number }\ntype _F<T> = { b: string } & T\ntype FileContext = _F<_B0>`,
				entity: "FileContext",
				expected: [],
			},
			{
				name: "a plain interface keeps its declared members",
				source: `interface FileContext { readonly path: string; readonly size: number; toUrl(): string; }`,
				entity: "FileContext",
				expected: [{ name: "path" }, { name: "size" }, { name: "toUrl" }],
			},
			{
				name: "a string union alias carries no members",
				source: `export type TodoStatus = "completed" | "in-progress" | "pending";`,
				entity: "TodoStatus",
				expected: [],
			},
		];

		it.each(cases)("$name", ({ source, entity, expected, extendsNames }) => {
			const result = entityToCanonicalShape(source, entity, "probe.ts");
			expect(result.canonical).not.toBeNull();
			const members = result.canonical?.members ?? [];
			expect(members.map((member) => member.name)).toEqual(expected.map((member) => member.name));
			expect(result.canonical?.extends).toEqual(extendsNames ?? []);
		});
	});
});
