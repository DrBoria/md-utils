// THE GRAPH ITSELF, FROM EDGES ALREADY RESOLVED: pure Maps, union-find and the
// leaf-first order. Nothing here parses or touches a disk — a caller that has
// scanned its files hands the edges over and gets the graph back, which is what
// makes the ordering testable without a parser.
import type { Graph, GraphComponent, GraphFile } from "./types";

const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The depth of every file: 0 for a leaf, `1 + the deepest file it imports` above it.
 * An island stuck in a cycle has no leaf, so it is entered at its smallest path.
 */
const depthsOf = (importsOf: Map<string, string[]>, known: Set<string>): Map<string, number> => {
	const depth = new Map<string, number>();
	const remaining = new Set(known);
	while (remaining.size > 0) {
		const ready = Array.from(remaining)
			.filter((path) => !(importsOf.get(path) ?? []).some((dep) => remaining.has(dep)))
			.sort(byPath);
		for (const path of ready.length > 0 ? ready : [Array.from(remaining).sort(byPath)[0]]) {
			let level = 0;
			for (const dep of importsOf.get(path) ?? []) level = Math.max(level, (depth.get(dep) ?? -1) + 1);
			depth.set(path, level);
			remaining.delete(path);
		}
	}

	return depth;
};

/**
 * The graph of one build: project edges only, islands by union-find, the leaf-first
 * order every parser walks. Keys are the caller's paths. A file is parsed for its
 * types, so its imports should already be in the graph; leaves-first is the one
 * order that satisfies it for a whole island.
 */
export function buildGraph(files: GraphFile[]): Graph {
	const known = new Set(files.map((file) => file.path));
	const targets = (file: GraphFile): string[] =>
		Array.from(new Set(file.edges.filter((edge) => !edge.external && edge.resolved !== null && known.has(edge.resolved)).map((edge) => edge.resolved ?? ""))).sort(byPath);
	const importsOf = new Map<string, string[]>(files.map((file): [string, string[]] => [file.path, targets(file)]));
	const importersOf = new Map<string, string[]>(files.map((file): [string, string[]] => [file.path, []]));
	importsOf.forEach((deps, path) => {
		for (const dep of deps) importersOf.get(dep)?.push(path);
	});
	importersOf.forEach((importers) => importers.sort(byPath));

	const parent = new Map<string, string>(files.map((file): [string, string] => [file.path, file.path]));
	const find = (start: string): string => {
		let root = start;
		for (let up = parent.get(root); up !== undefined && up !== root; up = parent.get(root)) root = up;
		for (let walk = start; walk !== root; ) {
			const next = parent.get(walk) ?? root;
			parent.set(walk, root);
			walk = next;
		}

		return root;
	};
	importsOf.forEach((deps, path) => {
		for (const dep of deps) {
			const left = find(path);
			const right = find(dep);
			if (left !== right) parent.set(left, right);
		}
	});

	const islands = new Map<string, string[]>();
	for (const file of files) {
		const root = find(file.path);
		islands.set(root, [...(islands.get(root) ?? []), file.path]);
	}
	const components: GraphComponent[] = Array.from(islands.values())
		.map((island) => ({ id: island.sort(byPath)[0], files: island }))
		.sort((a, b) => byPath(a.id, b.id));
	const depth = depthsOf(importsOf, known);
	const ordered = Array.from(known).sort((a, b) => (depth.get(a) ?? 0) - (depth.get(b) ?? 0) || byPath(a, b));

	return { importsOf, importersOf, components, depth, order: new Map(ordered.map((path, index): [string, number] => [path, index])) };
}
