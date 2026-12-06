import { describe, expect, it } from "vitest";

import { componentsOf, groupsOf, hubOf } from "@md-code/utils/algos";
import type { Edge, PairEdge } from "@md-code/utils/algos";

// The graph helpers as a caller uses them: an edge list in, components out.
// These tests state the listing rules — deterministic order, largest first, and
// a hub that is the best-connected node with a caller-chosen tie break.

const edge = (a: string, b: string): Edge<string> => ({ a, b });

describe("componentsOf", () => {
	it("splits a chain from an isolated edge into two components", () => {
		const components = componentsOf([edge("a", "b"), edge("b", "c"), edge("d", "e")]);

		expect(components).toEqual([
			["a", "b", "c"],
			["d", "e"],
		]);
	});

	it("spans every node of a component over three or more files", () => {
		const components = componentsOf([edge("a.ts", "b.ts"), edge("b.ts", "c.ts"), edge("c.ts", "a.ts")]);

		expect(components).toHaveLength(1);
		expect(components[0]).toEqual(["a.ts", "b.ts", "c.ts"]);
	});

	it("orders components by size, then by their first member", () => {
		const components = componentsOf([edge("z", "y"), edge("a", "b"), edge("c", "d"), edge("d", "e")]);

		expect(components).toEqual([
			["c", "d", "e"],
			["a", "b"],
			["y", "z"],
		]);
	});

	it("uses the caller's order when one is given", () => {
		const descending = (x: string, y: string): number => y.localeCompare(x);

		expect(componentsOf([edge("a", "b"), edge("b", "c")], descending)[0]).toEqual(["c", "b", "a"]);
	});

	it("ignores a node that appears in no edge", () => {
		expect(componentsOf([edge("a", "b"), edge("d", "e")])).toHaveLength(2);
	});
});

describe("hubOf", () => {
	it("picks the node with the most edges inside the component", () => {
		const component = ["a", "b", "c"];
		const edges = [edge("a", "b"), edge("a", "c"), edge("b", "c")];

		expect(hubOf(component, edges, (x, y) => x.localeCompare(y))).toBe("a");
	});

	it("breaks a tie with the caller's order, not the input order", () => {
		const component = ["b", "a"];
		const edges = [edge("a", "b")];
		const ascending = (x: string, y: string): number => x.localeCompare(y);

		expect(hubOf(component, edges, ascending)).toBe("a");
		expect(hubOf([...component].reverse(), edges, ascending)).toBe("a");
	});

	it("ignores edges leaving the component", () => {
		const component = ["a", "b", "c"];
		const edges = [edge("a", "c"), edge("a", "c"), edge("b", "outside")];

		expect(hubOf(component, edges, (x, y) => x.localeCompare(y))).toBe("a");
	});

	it("refuses an empty component", () => {
		expect(() => hubOf<string>([], [], (x, y) => x.localeCompare(y))).toThrow(RangeError);
	});
});

// `groupsOf` is the caller's whole rule: an edge list plus a minimum size in,
// the groups they form out. Every caller decides only two things — how many
// members is too few, and how a tie is broken. The weight of an edge is carried
// through untouched; the anchor is the best-connected member.
const pair = (a: string, b: string, score = 0.5): PairEdge<string> => ({ a, b, score });

describe("groupsOf", () => {
	it("turns a triangle into one group of three with its hub as anchor", () => {
		const groups = groupsOf([pair("a", "b"), pair("b", "c"), pair("a", "c")], 3);

		expect(groups).toHaveLength(1);
		expect(groups[0]?.members).toEqual(["a", "b", "c"]);
		expect(groups[0]?.anchor).toBe("a");
	});

	it("turns a chain of three edges into one group", () => {
		const groups = groupsOf([pair("a", "b"), pair("b", "c")], 3);

		expect(groups).toHaveLength(1);
		expect(groups[0]?.members).toEqual(["a", "b", "c"]);
		// The middle is joined to both ends: it is the only hub.
		expect(groups[0]?.anchor).toBe("b");
	});

	it("keeps the edges inside one group, in input order", () => {
		const edges = [pair("a", "b", 0.9), pair("b", "c", 0.4), pair("x", "y", 0.8)];
		const groups = groupsOf(edges, 3);

		expect(groups[0]?.edges).toEqual([pair("a", "b", 0.9), pair("b", "c", 0.4)]);
	});

	it("does not make a group out of one pair", () => {
		expect(groupsOf([pair("a", "b")], 3)).toEqual([]);
	});

	it("does not join two disjoint pairs into a group", () => {
		expect(groupsOf([pair("a", "b"), pair("c", "d")], 3)).toEqual([]);
	});

	it("breaks a hub tie with the caller's order", () => {
		const ascending = (x: string, y: string): number => x.localeCompare(y);
		const descending = (x: string, y: string): number => y.localeCompare(x);

		// Two members joined by one edge are each the hub of two nodes; the caller
		// decides which one is shown first.
		expect(groupsOf([pair("a", "b"), pair("b", "c")], 3, descending)[0]?.anchor).toBe("b");
		expect(groupsOf([pair("b", "a"), pair("a", "c")], 3, ascending)[0]?.anchor).toBe("a");
	});

	it("never keeps a component smaller than two members, whatever the floor", () => {
		expect(groupsOf([pair("a", "b")], 0)).toHaveLength(1);
	});
});
