import { describe, expect, it } from "vitest";

import { createGraph, islandsOf } from "@md-code/utils/graph";

// Two chains that share no edge stay two islands; an edge to an id the graph does
// not hold is not an edge of the graph, so it cannot glue the chains together.
// The level is leaf-first: a node with no outgoing edge is 0.

const node = (id: string): { id: string; type: string } => ({ id, type: "file" });

describe("islandsOf", () => {
	it("keeps two separate chains apart and ignores an edge to an outside id", () => {
		const graph = createGraph();
		for (const id of ["a", "b", "c", "d", "e"]) graph.addNode(node(id));

		expect(graph.addEdge("a", "b")).toBe(true);
		expect(graph.addEdge("b", "c")).toBe(true);
		expect(graph.addEdge("d", "e")).toBe(true);
		expect(graph.addEdge("c", "outside")).toBe(false);

		const islands = islandsOf(graph);
		const listed = islands.groups.map((group) => group.nodes.map((item) => item.id));

		expect(listed).toEqual([
			["a", "b", "c"],
			["d", "e"],
		]);
		expect(islands.levels.get("a")).toBe(2);
		expect(islands.levels.get("b")).toBe(1);
		expect(islands.levels.get("c")).toBe(0);
		expect(islands.levels.get("d")).toBe(1);
		expect(islands.levels.get("e")).toBe(0);
	});
});
