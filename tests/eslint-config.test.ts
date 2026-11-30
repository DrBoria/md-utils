import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { findEslintConfig, mdCodeSettings, readEslintConfig, readMdCodeSettings } from "../node/eslint-config";

// ── THE ONE READER OF THE PROJECT'S ESLINT CONFIG (CONFIG-INDEX 3) ─────────
//
// The rules get their options from ESLint; a CLI has to find the same values by
// itself, and this module is the only place that is allowed to guess how. It has to
// cope with what real repositories have: `eslint.config.js` in a CommonJS project,
// the same name in an ESM one, `.cjs`, `.mjs`, an exported array and a single
// exported block, a global `ignores` list and per-block ones.
//
// The tests are written as files on disk, not as objects handed to a function: the
// loading is half of the contract, and requiring an ESM file is the half that breaks.

const roots: string[] = [];

/** A project directory with the given files; nothing else is created. */
const project = (files: { [name: string]: string }): string => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "utils-eslint-config-"));
	roots.push(root);
	for (const [name, content] of Object.entries(files)) {
		const file = path.join(root, name);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, content);
	}

	return root;
};

afterEach(() => {
	for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
	roots.length = 0;
});

// The options a config built by `products.configure` + `fa.configs.with` carries, cut
// down to the keys a CLI reads.
const RULE_OPTIONS = `{
	root: "/repo",
	indexPath: "reports/index/file-index.jsonl",
	overviewPath: false,
	exportPath: "reports/utils-catalog.json",
	utilsFolder: ["packages/utils"],
}`;

describe("findEslintConfig", () => {
	it("finds the config ESLint would find, in ESLint's order", () => {
		const root = project({ "eslint.config.mjs": "export default [];\n", "eslint.config.cjs": "module.exports = [];\n" });
		expect(path.basename(findEslintConfig({ root }) ?? "")).toBe("eslint.config.mjs");
	});

	it("is null for a project without one", () => {
		expect(findEslintConfig({ root: project({ "package.json": "{}\n" }) })).toBeNull();
	});
});

describe("readEslintConfig", () => {
	it("reads a CommonJS array and keeps the blocks in order", async () => {
		const root = project({
			"eslint.config.cjs": `
				const options = ${RULE_OPTIONS};
				module.exports = [
					{ ignores: ["dist/**", "reports/**"] },
					{ files: ["**/*.ts"], rules: { "md-code/follow-architecture": ["error", { config: "architecture.yaml", indexPath: "reports/index/file-index.jsonl" }] } },
					{ files: ["**/*.ts"], rules: { "md-code-utils/utils-uniqueness": ["error", options] } },
				];
				module.exports.ignores = ["dist/**", "reports/**", ".turbo/**"];
			`,
		});
		const loaded = await readEslintConfig({ root });
		expect(loaded?.blocks).toHaveLength(3);
		// The array's own property comes first — it is the list ESLint treats as global.
		expect(loaded?.ignores).toEqual(["dist/**", "reports/**", ".turbo/**"]);
	});

	it("reads an ESM default export array from `.mjs`", async () => {
		const root = project({ "eslint.config.mjs": `const options = ${RULE_OPTIONS};\nexport default [{ rules: { "md-code-utils/utils-uniqueness": ["error", options] } }];\n` });
		const loaded = await readEslintConfig({ root });
		expect(loaded?.blocks).toHaveLength(1);
		expect(loaded?.blocks[0].rules).toHaveProperty("md-code-utils/utils-uniqueness");
	});

	it("reads an ES module under the `.js` name — `require` refuses it, the reader does not", async () => {
		const root = project({
			"package.json": `{ "type": "module" }\n`,
			"eslint.config.js": `export default [{ ignores: ["out/**"], rules: {} }];\n`,
		});
		const loaded = await readEslintConfig({ root });
		expect(loaded?.ignores).toEqual(["out/**"]);
	});

	it("reads a single exported block as one block", async () => {
		const root = project({ "eslint.config.cjs": `module.exports = { ignores: ["**/dist/**"], rules: {} };\n` });
		const loaded = await readEslintConfig({ root });
		expect(loaded?.blocks).toHaveLength(1);
		expect(loaded?.ignores).toEqual(["**/dist/**"]);
	});

	it("is null when the project has no config", async () => {
		expect(await readEslintConfig({ root: project({}) })).toBeNull();
	});

	it("throws when the config is there but does not load — a broken config is not a file to skip", async () => {
		const root = project({ "eslint.config.cjs": "module.exports = {{{;\n" });
		await expect(readEslintConfig({ root })).rejects.toThrow();
	});

	it("does not take a block's file-scoped ignores for the global list", async () => {
		const root = project({
			"eslint.config.cjs": `module.exports = [
				{ ignores: ["dist/**"] },
				{ files: ["**/tests/**"], ignores: ["**/fixtures/**"], rules: {} },
			];\n`,
		});
		expect((await readEslintConfig({ root }))?.ignores).toEqual(["dist/**"]);
	});
});

describe("mdCodeSettings", () => {
	it("gives the CLI the options the rules were given, per tool", async () => {
		const root = project({
			"eslint.config.cjs": `
				const options = ${RULE_OPTIONS};
				module.exports = [
					{ ignores: ["dist/**"] },
					{ ignores: ["dist/**"] },
					{ files: ["**/*.ts"], rules: {
						"md-code-utils/utils-uniqueness": ["error", { ...options, utilsFolder: ["packages/utils"] }],
						"md-code-entities/entities-uniqueness": ["error", { ...options, exportPath: "reports/entities-catalog.json", roots: ["."] }],
						"md-code-components/component-uniqueness": ["error", { ...options, componentsFolder: ["packages/components"] }],
						"md-code/follow-architecture": ["error", { config: "architecture.yaml", ignores: ["dist/**", "legacy/**"], exportPath: false }],
					} },
				];\n`,
		});
		const settings = await readMdCodeSettings({ root });
		expect(settings.file).toBe(path.join(root, "eslint.config.cjs"));
		expect(settings.root).toBe("/repo");
		expect(settings.indexPath).toBe("reports/index/file-index.jsonl");
		expect(settings.exportPath).toBe("reports/utils-catalog.json");
		expect(settings.ignores).toEqual(["dist/**"]);
		expect(settings.tools.utils?.utilsFolder).toEqual(["packages/utils"]);
		expect(settings.tools.entities?.roots).toEqual(["."]);
		expect(settings.tools.components?.componentsFolder).toEqual(["packages/components"]);
		expect(settings.tools.fa?.config).toBe("architecture.yaml");
		expect(settings.tools.fa?.ignores).toEqual(["dist/**", "legacy/**"]);
	});

	it("takes the shared keys from whichever tool names them first", async () => {
		const root = project({
			"eslint.config.cjs": `module.exports = [{ files: ["**/*.ts"], rules: {
				"md-code/follow-architecture": ["error", { config: "architecture.yaml", indexPath: "reports/index/file-index.jsonl" }],
			} }];\n`,
		});
		const settings = await readMdCodeSettings({ root });
		expect(settings.indexPath).toBe("reports/index/file-index.jsonl");
		expect(settings.root).toBeNull();
		expect(settings.tools.utils).toBeUndefined();
	});

	it("keeps an index that was turned off as off, not as absent", async () => {
		const root = project({ "eslint.config.cjs": `module.exports = [{ rules: { "md-code/follow-architecture": ["error", { config: "architecture.yaml", indexPath: false }] } }];\n` });
		expect((await readMdCodeSettings({ root })).indexPath).toBe(false);
	});

	it("answers nothing for a project without a config", async () => {
		const settings = await readMdCodeSettings({ root: project({}) });
		expect(settings).toEqual({ file: null, root: null, indexPath: null, exportPath: null, ignores: [], tools: {} });
	});

	it("answers nothing for a config that wires no md-code rule at all", async () => {
		const loaded = await readEslintConfig({ root: project({ "eslint.config.cjs": `module.exports = [{ rules: { "no-console": "error" } }];\n` }) });
		expect(mdCodeSettings(loaded).tools).toEqual({});
	});
});
