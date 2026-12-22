// THE SHEET RUNNER, DRIVEN THROUGH THE BUILT PACKAGE.
//
// Every case here writes real sheet files into a fresh temp folder, hands them
// to the exported runner and reads back what a user of a rule would see: the
// messages of the named rule, the exit code, whether the copy was removed, and
// which files the run wrote. Everything transient lives under `os.tmpdir()` and
// is removed when the test file ends — nothing is written into the repository.

import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

import { ESLint } from "eslint";
import { afterAll, describe, expect, it } from "vitest";

import { ensureDir, walk, writeFileAtomic } from "@md-code/utils/fs";
import { runReferenceSheet } from "@md-code/utils/testing/references";
import type { SheetRun } from "@md-code/utils/testing/references";

const ESLINT_DIR = path.dirname(createRequire(import.meta.url).resolve("eslint/package.json"));

const WORK_DIR = mkdtempSync(path.join(tmpdir(), "md-code-runner-test-"));

afterAll(() => {
	rmSync(WORK_DIR, { recursive: true, force: true });
});

/** The sheet root every case writes into. */
const SHEET_ROOT = path.join(WORK_DIR, "sheets");

/** A config whose one rule flags the first statement of every file. */
const PROBE_CONFIG = `module.exports = (ruleOptions) => [{ files: ["**/*.js"], plugins: { probe: { rules: { always: { meta: { type: "problem", schema: [] }, create: (context) => ({ Program: (node) => context.report({ node, message: "probe" }) }) } } } }, rules: { "probe/always": ["error", ...(ruleOptions ?? [])] } }];`;

/** The same rule, plus a file written into the folder the linter runs in. */
const WRITER_CONFIG = `module.exports = (ruleOptions) => [{ files: ["**/*.js"], plugins: { probe: { rules: { always: { meta: { type: "problem", schema: [] }, create: (context) => ({ Program: (node) => { require("node:fs").writeFileSync("out.txt", "x"); context.report({ node, message: "probe" }); } }) } } } }, rules: { "probe/always": ["error", ...(ruleOptions ?? [])] } }];`;

/** A flat config that states the file area: JS files, the ignored folder left out. */
const AREA_CONFIG = `module.exports = [
	{ ignores: ["ignored/**"] },
	{
		files: ["**/*.js"],
		plugins: { probe: { rules: { always: { meta: { type: "problem", schema: [] }, create: (context) => ({ Program: (node) => context.report({ node, message: "probe" }) }) } } } },
		rules: { "probe/always": ["error"] },
	},
];`;

/** One file per entry, under a folder named `name`; returns that folder. */
const makeSheet = (name: string, files: Readonly<Record<string, string>>): string => {
	const sheetDir = path.join(SHEET_ROOT, name);
	for (const [relative, text] of Object.entries(files)) {
		const target = path.join(sheetDir, relative);
		ensureDir(path.dirname(target));
		writeFileAtomic(target, text);
	}

	return sheetDir;
};

/** Write one config body under the sheet root; returns its absolute path. */
const makeConfig = (name: string, body: string): string => {
	ensureDir(SHEET_ROOT);
	const file = path.join(SHEET_ROOT, name);
	writeFileAtomic(file, body);

	return file;
};

/** True when the folder cannot be read any more, which a removed folder proves. */
const folderIsGone = (dir: string): boolean => {
	let unreadable = false;
	walk(dir, {
		exts: [""],
		ignoreDirs: [],
		dot: true,
		onUnreadable: () => {
			unreadable = true;
		},
	});

	return unreadable;
};

/** True when a walk of the file's own folder finds it. */
const fileIsThere = (file: string): boolean =>
	walk(path.dirname(file), { exts: [path.extname(file)], ignoreDirs: [], dot: true }).includes(file);

interface CaseInput {
	sheetDir: string;
	configFile: string;
	ruleId: string;
	timeoutMs: number;
	patterns?: readonly string[];
	copyOut?: readonly { from: string; to: string }[];
}

/** Run one sheet the way a caller would: the sheet's own files are the target. */
const runCase = (input: CaseInput): Promise<SheetRun> =>
	runReferenceSheet({
		sheetDir: input.sheetDir,
		eslintDir: ESLINT_DIR,
		configFile: input.configFile,
		patterns: input.patterns ?? ["**/*.js"],
		ruleId: input.ruleId,
		timeoutMs: input.timeoutMs,
		copyOut: input.copyOut,
	});

/** One message as the sheet comparison key reads it: `path:line:code`. */
const messageKeys = (
	messages: readonly { readonly path: string; readonly line: number | null | undefined; readonly messageId: string | null; readonly message: string }[],
): readonly string[] =>
	messages.map((message) => `${message.path}:${String(message.line)}:${message.messageId ?? message.message}`);

describe("runReferenceSheet", () => {
	it("keeps one message per linted file and removes the copy", async () => {
		const sheetDir = makeSheet("dup", { "a.js": "const x = 1;\n", "b.js": "const x = 1;\n" });
		const configFile = makeConfig("dup-config.cjs", PROBE_CONFIG);

		const run = await runCase({ sheetDir, configFile, ruleId: "probe/always", timeoutMs: 60000 });

		expect(run.messages.map((message) => [message.path, message.line, message.severity, message.messageId])).toEqual([
			["a.js", 1, 2, null],
			["b.js", 1, 2, null],
		]);
		expect(run.lintedFiles).toBe(2);
		expect(run.exitCode).toBe(1);
		expect(run.timedOut).toBe(false);
		expect(run.otherRuleMessages).toBe(0);
		expect(run.cleanedUp).toBe(true);
		expect(folderIsGone(run.runDir)).toBe(true);
	});

	it("counts the messages of every other rule instead of keeping them", async () => {
		const sheetDir = makeSheet("dup", { "a.js": "const x = 1;\n", "b.js": "const x = 1;\n" });
		const configFile = makeConfig("dup-config.cjs", PROBE_CONFIG);

		const run = await runCase({ sheetDir, configFile, ruleId: "other/rule", timeoutMs: 60000 });

		expect(run.messages).toHaveLength(0);
		expect(run.otherRuleMessages).toBe(2);
	});

	it("kills a linter that never finishes and reports no messages", async () => {
		const sheetDir = makeSheet("stall", { "a.js": "const x = 1;\n" });
		const configFile = makeConfig("stall-config.cjs", "module.exports = []; while (true) {}");

		const run = await runCase({ sheetDir, configFile, ruleId: "probe/always", timeoutMs: 3000 });

		expect(run.timedOut).toBe(true);
		expect(run.exitCode).toBeNull();
		expect(run.messages).toHaveLength(0);
		expect(folderIsGone(run.runDir)).toBe(true);
	});

	it("lints the files of sub-folders as well", async () => {
		const sheetDir = makeSheet("nested", { "src/a.js": "const x = 1;\n", "src/deep/b.js": "const x = 1;\n" });
		const configFile = makeConfig("nested-config.cjs", PROBE_CONFIG);

		const run = await runCase({ sheetDir, configFile, ruleId: "probe/always", timeoutMs: 60000 });

		expect(run.messages.map((message) => message.path)).toEqual(["src/a.js", "src/deep/b.js"]);
		expect(run.lintedFiles).toBe(2);
	});

	it("lists what the run wrote and copies a named file out", async () => {
		const sheetDir = makeSheet("writer", { "a.js": "const x = 1;\n" });
		const configFile = makeConfig("writer-config.cjs", WRITER_CONFIG);

		const plain = await runCase({ sheetDir, configFile, ruleId: "probe/always", timeoutMs: 60000 });
		const { artifacts } = plain;
		expect(artifacts).toContain("out.txt");

		const destination = path.join(WORK_DIR, "kept-out.txt");
		const kept = await runCase({
			sheetDir,
			configFile,
			ruleId: "probe/always",
			timeoutMs: 60000,
			copyOut: [{ from: "out.txt", to: destination }],
		});

		expect(kept.copiedOut["out.txt"]).toBe(destination);
		expect(fileIsThere(destination)).toBe(true);
	});

	it("reports the same findings through the ESLint class API as through the CLI", async () => {
		const sheetDir = makeSheet("area", {
			"a.js": "const a = 1;\n",
			"b.js": "const b = 2;\n",
			"ignored/c.js": "const c = 3;\n",
		});
		const configFile = makeConfig("area-config.cjs", AREA_CONFIG);

		const cli = await runCase({ sheetDir, configFile, ruleId: "probe/always", timeoutMs: 60000, patterns: ["."] });
		expect(cli.stderr, "the CLI run printed no error").toBe("");
		expect(messageKeys(cli.messages), "files and ignores select the area").toEqual(["a.js:1:probe", "b.js:1:probe"]);

		const apiRunDir = path.join(WORK_DIR, "api-run");
		rmSync(apiRunDir, { recursive: true, force: true });
		cpSync(sheetDir, apiRunDir, { recursive: true });
		const eslint = new ESLint({ cwd: apiRunDir, overrideConfigFile: configFile });
		const results = await eslint.lintFiles(["."]);
		const apiPaths = results.map((result) => path.relative(apiRunDir, result.filePath).split(path.sep).join("/"));
		expect(apiPaths, "the ignored folder is not linted").not.toContain("ignored/c.js");
		const apiMessages = results.flatMap((result) =>
			result.messages.map((message) => ({
				path: path.relative(apiRunDir, result.filePath).split(path.sep).join("/"),
				line: message.line,
				messageId: message.messageId ?? null,
				message: message.message,
			})),
		);
		apiMessages.sort((left, right) => left.path.localeCompare(right.path) || (left.line ?? 0) - (right.line ?? 0));
		expect(messageKeys(apiMessages), "the API run reports the CLI findings").toEqual(messageKeys(cli.messages));
	});
});
