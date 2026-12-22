import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";

const rootDir = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
	build: {
		outDir: "dist",
		emptyOutDir: true,

		lib: {
			entry: {
				index: resolve(rootDir, "index.ts"),
				date: resolve(rootDir, "date/index.ts"),
				mapping: resolve(rootDir, "mapping/index.ts"),
				"mapping/mergeDeep": resolve(rootDir, "mapping/mergeDeep.ts"),
				text: resolve(rootDir, "text/index.ts"),
				"text/fuzzy": resolve(rootDir, "text/fuzzy.ts"),
				// Historical subpath of `function/debounce`.
				debounce: resolve(rootDir, "function/debounce.ts"),
				// Historical subpath of `collection/page`.
				withPagination: resolve(rootDir, "collection/page.ts"),
				collection: resolve(rootDir, "collection/index.ts"),
				"collection/counter": resolve(rootDir, "collection/counter.ts"),
				"collection/lookup": resolve(rootDir, "collection/lookup.ts"),
				math: resolve(rootDir, "math/index.ts"),
				format: resolve(rootDir, "format/index.ts"),
				function: resolve(rootDir, "function/index.ts"),
				evidence: resolve(rootDir, "evidence/index.ts"),
				"evidence/scoring": resolve(rootDir, "evidence/scoring/index.ts"),
				"testing/references": resolve(rootDir, "testing/references/index.ts"),
				algos: resolve(rootDir, "algos/index.ts"),
				"algos/classes": resolve(rootDir, "algos/classes.ts"),
				"algos/partition-topological-batches": resolve(rootDir, "algos/partition-topological-batches.ts"),
				chain: resolve(rootDir, "chain/index.ts"),
				"chain/node": resolve(rootDir, "chain/node.ts"),
				errors: resolve(rootDir, "errors/index.ts"),
				json: resolve(rootDir, "json/index.ts"),
				"json/node": resolve(rootDir, "json/node.ts"),
				hash: resolve(rootDir, "hash/index.ts"),
				"hash/layer-hash": resolve(rootDir, "hash/layer-hash.ts"),
				graph: resolve(rootDir, "graph.ts"),
				parallelism: resolve(rootDir, "parallelism/index.ts"),
				logger: resolve(rootDir, "logger/index.ts"),
				fs: resolve(rootDir, "fs/index.ts"),
				"fs/aliases": resolve(rootDir, "fs/aliases.ts"),
				"fs/imports": resolve(rootDir, "fs/imports.ts"),
				// The browser side of a test; `dist/testing.js` is its entry.
				testing: resolve(rootDir, "testing/index.ts"),
				csr: resolve(rootDir, "csr/index.ts"),
				"csr/pair-selection": resolve(rootDir, "csr/pair-selection.ts"),
				"csr/edge-walk": resolve(rootDir, "csr/edge-walk.ts"),
				normalize: resolve(rootDir, "normalize/index.ts"),
				"normalize/glob-match": resolve(rootDir, "normalize/glob-match.ts"),
				"normalize/span": resolve(rootDir, "normalize/span.ts"),
				"normalize/css": resolve(rootDir, "normalize/css/index.ts"),
				"normalize/css/canonical-css": resolve(rootDir, "normalize/css/canonical-css.ts"),
				"normalize/css/tailwind-css": resolve(rootDir, "normalize/css/tailwind-css.ts"),
				"normalize/css/styled-css": resolve(rootDir, "normalize/css/styled-css.ts"),
				"normalize/css/scss-css": resolve(rootDir, "normalize/css/scss-css.ts"),
				"normalize/ast": resolve(rootDir, "normalize/ast/index.ts"),
				"normalize/ast/ts-layers": resolve(rootDir, "normalize/ast/ts-layers.ts"),
				"normalize/markup": resolve(rootDir, "normalize/markup/index.ts"),
				"normalize/markup/tag-closeness": resolve(rootDir, "normalize/markup/tag-closeness.ts"),
				"normalize/markup/react-html": resolve(rootDir, "normalize/markup/react-html.ts"),
				"normalize/markup/vue-html": resolve(rootDir, "normalize/markup/vue-html.ts"),
				"normalize/markup/angular-html": resolve(rootDir, "normalize/markup/angular-html.ts"),
				"match/blob": resolve(rootDir, "match/blob.ts"),
				"report/phrases": resolve(rootDir, "report/phrases/index.ts"),
			},
			formats: ["es"],
			fileName: (_format, entryName) => `${entryName}.js`,
		},

		rolldownOptions: {
			external: [/^node:/, /^react($|\/)/, /^react-dom($|\/)/, /^styled-components($|\/)/, /^@md\//],
			treeshake: true,
		},
	},
});
