// HOLDING A RUN AGAINST WHAT A SHEET DEMANDS.
//
// One real run is made once, then the same run is held against several sheets:
// the whole sheet, a sheet with one wanted entry dropped, a sheet demanding the
// wrong severity and a sheet demanding a line the run never printed. A missing
// entry must never be read as a pass, so every case states its lists explicitly.

import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ensureDir, writeFileAtomic } from "@md-code/utils/fs";
import { diffSheet, runReferenceSheet } from "@md-code/utils/testing/references";
import type { SheetExpectation, SheetMessage, SheetRun } from "@md-code/utils/testing/references";

const ESLINT_DIR = path.dirname(createRequire(import.meta.url).resolve("eslint/package.json"));

const WORK_DIR = mkdtempSync(path.join(tmpdir(), "md-code-utils-"));

afterAll(() => {
	rmSync(WORK_DIR, { recursive: true, force: true });
});

const SHEET_ROOT = path.join(WORK_DIR, "sheets");
const RUN_ROOT = path.join(WORK_DIR, "runs");

/** A config whose one rule flags the first statement of every file. */
const PROBE_CONFIG = `module.exports = (ruleOptions) => [{ files: ["**/*.js"], plugins: { probe: { rules: { always: { meta: { type: "problem", schema: [] }, create: (context) => ({ Program: (node) => context.report({ node, message: "probe" }) }) } } } }, rules: { "probe/always": ["error", ...(ruleOptions ?? [])] } }];`;

/** The message text a rule without a message id prints. */
const PROBE_TEXT = "probe";

/** One demanded entry, built from the values this suite always uses. */
const demand = (file: string, line: number, severity: 1 | 2): SheetExpectation => ({
	path: file,
	line,
	code: PROBE_TEXT,
	severity,
});

const ALL_DEMANDED: readonly SheetExpectation[] = [demand("a.js", 1, 2), demand("b.js", 1, 2)];

let run: SheetRun;

beforeAll(async () => {
	ensureDir(RUN_ROOT);

	// The sheet the run of the other suite lints: two files, one message each.
	const sheetDir = path.join(SHEET_ROOT, "dup-diff");
	ensureDir(sheetDir);
	writeFileAtomic(path.join(sheetDir, "a.js"), "const x = 1;\n");
	writeFileAtomic(path.join(sheetDir, "b.js"), "const x = 1;\n");

	const configFile = path.join(SHEET_ROOT, "diff-config.cjs");
	ensureDir(SHEET_ROOT);
	writeFileAtomic(configFile, PROBE_CONFIG);

	run = await runReferenceSheet({
		sheetDir,
		workDir: RUN_ROOT,
		eslintDir: ESLINT_DIR,
		configFile,
		patterns: ["**/*.js"],
		ruleId: "probe/always",
		timeoutMs: 60000,
	});
});

/** True when a key of the run is the file and line the sheet names. */
const keysOf = (messages: readonly SheetMessage[]): readonly string[] =>
	messages.map((message) => `${message.path}:${String(message.line)}`);

describe("diffSheet", () => {
	it("passes a sheet the run satisfies in full", () => {
		const diff = diffSheet(run, ALL_DEMANDED);

		expect(keysOf(run.messages)).toEqual(["a.js:1", "b.js:1"]);
		expect(diff.ok).toBe(true);
		expect(diff.missing).toHaveLength(0);
		expect(diff.unexpected).toHaveLength(0);
		expect(diff.severityMismatch).toHaveLength(0);
	});

	it("calls a printed key the sheet does not demand unexpected", () => {
		const diff = diffSheet(run, [ALL_DEMANDED[1]]);

		expect(diff.ok).toBe(false);
		expect(diff.missing).toHaveLength(0);
		expect(diff.unexpected).toHaveLength(1);
		expect(diff.unexpected[0]).toBe("a.js:1:probe");
	});

	it("reports a severity the sheet demands but the run did not print", () => {
		const diff = diffSheet(run, [{ ...ALL_DEMANDED[0], severity: 1 }, ALL_DEMANDED[1]]);

		expect(diff.ok).toBe(false);
		expect(diff.severityMismatch).toHaveLength(1);
		expect(diff.severityMismatch[0]).toBe("a.js:1:probe");
	});

	it("calls a demanded line the run never printed missing", () => {
		const diff = diffSheet(run, [demand("a.js", 9, 2), ALL_DEMANDED[1]]);

		expect(diff.ok).toBe(false);
		expect(diff.missing).toHaveLength(1);
		expect(diff.missing[0]).toBe("a.js:9:probe");
	});

	it("leaves a sheet without members exactly as before", () => {
		const diff = diffSheet(run, [demand("a.js", 1, 2), demand("b.js", 1, 2)]);

		expect(diff.members).toEqual([]);
		expect(diff.ok).toBe(true);
	});
});

// ── A GROUP IS ONE FINDING ──────────────────────────────────────────────────
//
// One message of the rule sits at the anchor's place, carries the group's code
// and names every member by file and line. No other message of the rule may be
// printed in the sheet: a pair inside the group is not a finding of its own.
// These cases drive `diffSheet` with a synthetic run, so each failure is read on
// its own and the check cannot pass by skipping members.

const GROUP = "groupOfDuplicates";

/** One message as a run keeps it; only the fields a group check reads matter here. */
const messageOf = (file: string, line: number, messageId: string, text: string): SheetMessage => ({
	path: file,
	line,
	column: 1,
	endLine: line,
	endColumn: 1,
	severity: 2,
	messageId,
	message: text,
});

/** A run holding exactly the messages a case hands in. */
const runOf = (messages: readonly SheetMessage[]): SheetRun => ({
	runDir: path.join(WORK_DIR, "synthetic"),
	cleanedUp: true,
	timedOut: false,
	exitCode: 1,
	durationMs: 1,
	lintedFiles: 1,
	messages,
	messagesAsReport: [],
	otherRuleMessages: 0,
	stderr: "",
	artifacts: [],
	copiedOut: {},
	rerun: null,
});

/** The group one sheet demands: `A` at `a.ts:1`, and two other members. */
const GROUP_EXPECTATION: SheetExpectation = {
	path: "a.ts",
	line: 1,
	code: GROUP,
	severity: 2,
	members: [
		{ name: "B", path: "b.ts", line: 1 },
		{ name: "C", path: "c.ts", line: 3 },
	],
};

const GROUP_TEXT =
	"`A` is duplicated by `B` (b.ts:1), `C` (c.ts:3) — group of 2 duplicates — score 0.80 (structure 0.80)";

describe("diffSheet members", () => {
	it("passes a group whose message names every member by file and line", () => {
		const diff = diffSheet(runOf([messageOf("a.ts", 1, GROUP, GROUP_TEXT)]), [GROUP_EXPECTATION]);

		expect(diff.members).toEqual([]);
		expect(diff.ok).toBe(true);
	});

	it("names a member the message leaves out, printing the actual text", () => {
		const text = "`A` is duplicated by `B` (b.ts:1) — group of 1 duplicates — score 0.80 (structure 0.80)";
		const diff = diffSheet(runOf([messageOf("a.ts", 1, GROUP, text)]), [GROUP_EXPECTATION]);

		expect(diff.ok).toBe(false);
		expect(diff.members).toEqual(["a.ts:1: member `C` c.ts:3 is not named by file and line in the message: «" + text + "»"]);
	});

	it("names a member the message prints at the wrong line", () => {
		const text = "`A` is duplicated by `B` (b.ts:1), `C` (c.ts:9) — group of 2 duplicates — score 0.80 (structure 0.80)";
		const diff = diffSheet(runOf([messageOf("a.ts", 1, GROUP, text)]), [GROUP_EXPECTATION]);

		expect(diff.members).toEqual(["a.ts:1: member `C` c.ts:3 is not named by file and line in the message: «" + text + "»"]);
	});

	it("fails when the run printed no group message at all, and says what it printed", () => {
		const pairs = [
			messageOf("b.ts", 1, "duplicate", "`B` repeats `A` — score 0.90 (structure 0.90)"),
			messageOf("c.ts", 1, "duplicate", "`C` repeats `A` — score 0.84 (structure 0.84)"),
		];
		const diff = diffSheet(runOf(pairs), [GROUP_EXPECTATION]);

		expect(diff.ok).toBe(false);
		expect(diff.missing).toHaveLength(1);
		expect(diff.missing[0]).toContain("expected exactly one `groupOfDuplicates` message at a.ts:1 listing 2 member(s), got 0");
		expect(diff.missing[0]).toContain("b.ts:1:duplicate, c.ts:1:duplicate");
		expect(diff.unexpected).toEqual(["b.ts:1:duplicate", "c.ts:1:duplicate"]);
	});

	it("fails when the group message sits anywhere but the anchor's place", () => {
		const diff = diffSheet(runOf([messageOf("x.ts", 1, GROUP, GROUP_TEXT)]), [GROUP_EXPECTATION]);

		expect(diff.missing[0]).toContain("expected exactly one `groupOfDuplicates` message at a.ts:1 listing 2 member(s), got 0");
		expect(diff.unexpected).toEqual(["x.ts:1:groupOfDuplicates"]);
	});

	it("fails a run that printed the group twice at the anchor's place", () => {
		const diff = diffSheet(runOf([messageOf("a.ts", 1, GROUP, GROUP_TEXT), messageOf("a.ts", 1, GROUP, GROUP_TEXT)]), [
			GROUP_EXPECTATION,
		]);

		expect(diff.missing[0]).toContain("expected exactly one `groupOfDuplicates` message at a.ts:1 listing 2 member(s), got 2");
	});

	it("refuses a pair message inside the group as an unexpected finding", () => {
		const own = "`C` repeats `A` — score 0.90 (structure 0.90)";
		const diff = diffSheet(runOf([messageOf("a.ts", 1, GROUP, GROUP_TEXT), messageOf("c.ts", 3, "duplicate", own)]), [
			GROUP_EXPECTATION,
		]);

		expect(diff.unexpected).toEqual(["c.ts:3:duplicate"]);
		expect(diff.ok).toBe(false);
	});

	it("accepts a message that lists one member, and refuses a sheet that names none", () => {
		const one = "`A` is duplicated by `B` (b.ts:1) — group of 1 duplicates — score 0.80 (structure 0.80)";
		const thin: SheetExpectation = { ...GROUP_EXPECTATION, members: [{ name: "B", path: "b.ts", line: 1 }] };
		const single = diffSheet(runOf([messageOf("a.ts", 1, GROUP, one)]), [thin]);
		expect(single.ok).toBe(true);

		const none: SheetExpectation = { ...GROUP_EXPECTATION, members: [] };
		const empty = diffSheet(runOf([messageOf("a.ts", 1, GROUP, one)]), [none]);
		expect(empty.missing[0]).toContain("listing 0 member(s), got a sheet with no member");
	});
});
