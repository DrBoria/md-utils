import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const rootDir = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
	// The tests import the package by its own subpaths (`@md-code/utils/algos`).
	// Point those at this package's source, exactly like the sections package, so
	// a test cannot pass against a stale `dist` build.
	resolve: {
		alias: { "@md-code/utils": rootDir },
	},
	test: {
		include: ["tests/**/*.test.ts"],
		exclude: ["**/node_modules/**", "**/dist/**"],
	},
});
