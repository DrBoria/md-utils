// The shapes of an import graph, without the TypeScript machinery that fills
// them: kinds and names for one specifier, one export per row, the resolved edge
// as the graph sees it (`external`: not our file), and the graph of one build.
// The scan and the resolution, which do reach the parser, are the neighbouring
// modules of the same subpath, `@md-code/utils/import-graph`.

export type ImportKind = "import" | "export" | "type" | "dynamic" | "require";
export type ImportName = { local: string; imported: string };
export type ImportEdge = { spec: string; kind: ImportKind; names: ImportName[] };
export type ExportRow = { local: string; exported: string };
export type ModuleScan = { imports: ImportEdge[]; exports: ExportRow[] };
export type ResolvedEdge = ImportEdge & { resolved: string | null; external: boolean };
export type GraphFile = { path: string; edges: ResolvedEdge[] };
export type GraphComponent = { id: string; files: string[] };
// Both directions of every project edge, the islands, and the one order to extract in
// — `order` is a position, `depth` the longest chain from a leaf (0).
export type Graph = {
	importsOf: Map<string, string[]>;
	importersOf: Map<string, string[]>;
	components: GraphComponent[];
	order: Map<string, number>;
	depth: Map<string, number>;
};
