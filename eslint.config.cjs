// The canon has to be linted like the code that is compared against it. Without
// this file `packages/utils/**` was the one folder no config covered — the very
// folder `utils-uniqueness` scans as its reference set.
//
// Shared configs come from the `@md-code/config` devDependency (the repository is
// standalone, there is no sibling `packages/eslint` to require by path).
"use strict";

const { base: baseConfig, products: productsConfig } = require("@md-code/config/eslint");
const path = require("node:path");
  // The scan scope of the repository this package lives in comes from the ONE place
  // it is stated — the root `eslint.config.cjs` — so `eslint .` here skips exactly
  // what a repo-wide run skips. Never a copy.
  const repositoryConfig = require(path.resolve(__dirname, "..", "..", "eslint.config.cjs"));

module.exports = [
  ...baseConfig,
  {
    // `tests/**` exercises the helpers with deliberately odd shapes; the build and
    // test configs are outside the typed lint project, so the type-aware parser
    // must not be handed them.
    ignores: [
      "dist/**",
      "node_modules/**",
      "reports/**",
      "tests/**",
      // Repo tooling, not shipped code: it lives outside the typed project.
      "scripts/**",
      "vite.config.ts",
      "vitest.config.ts",
    ],
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    // `base.js` asks for type information (`project: true`); this package keeps a
    // single project, so point the parser at it explicitly instead of letting it
    // guess from the cwd.
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.json"],
        tsconfigRootDir: __dirname,
      },
    },
  },
  // The uniqueness rules anchor their root on the nearest `.git` above the linted
  // file — and this package is a repository of its own, so that would be THIS
  // folder, not the monorepo whose `.turbo/md-code/file-index.jsonl` they read. The
  // monorepo root is therefore stated here, in the package's ESLint config: two
  // levels above this file.
  // The repository scope, from the root config.
  { ignores: repositoryConfig.ignores },
  ...productsConfig.configure({ root: path.resolve(__dirname, "..", "..") }),
];
