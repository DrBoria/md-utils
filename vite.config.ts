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
				math: resolve(rootDir, "math/index.ts"),
				format: resolve(rootDir, "format/index.ts"),
				function: resolve(rootDir, "function/index.ts"),
				evidence: resolve(rootDir, "evidence/index.ts"),
				"evidence/scoring": resolve(rootDir, "evidence/scoring/index.ts"),
				"testing/references": resolve(rootDir, "testing/references/index.ts"),
				similarity: resolve(rootDir, "similarity/index.ts"),
				algos: resolve(rootDir, "algos/index.ts"),
				chain: resolve(rootDir, "chain/index.ts"),
				"chain/node": resolve(rootDir, "chain/node.ts"),
				errors: resolve(rootDir, "errors/index.ts"),
				json: resolve(rootDir, "json/index.ts"),
				"json/node": resolve(rootDir, "json/node.ts"),
				hash: resolve(rootDir, "hash/index.ts"),
				"hash/config": resolve(rootDir, "hash/config.ts"),
				"hash/node/index": resolve(rootDir, "hash/node/index.ts"),
				// The storage layer keeps its own folder; `dist/index/index.js` is its entry.
				"index/index": resolve(rootDir, "index/index.ts"),
				"index/persist": resolve(rootDir, "index/persist.ts"),
				"index/cache": resolve(rootDir, "index/cache.ts"),
				graph: resolve(rootDir, "graph.ts"),
				parallelism: resolve(rootDir, "parallelism/index.ts"),
				profiler: resolve(rootDir, "profiler/index.ts"),
				logger: resolve(rootDir, "logger/index.ts"),
				process: resolve(rootDir, "process/index.ts"),
				fs: resolve(rootDir, "fs/index.ts"),
				"fs/aliases": resolve(rootDir, "fs/aliases.ts"),
				"fs/imports": resolve(rootDir, "fs/imports.ts"),
				// The browser side of a test; `dist/tests.js` is its entry.
				tests: resolve(rootDir, "tests/index.ts"),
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
