// ── ONE SHEET, COPIED AND LINTED ────────────────────────────────────────────
//
// A sheet folder plus a config go into a fresh folder; the real CLI is started
// on the copy, its JSON is read for the caller's rule, and the copy is removed.
// Nothing from the linted package is imported: the process boundary is the whole
// point of the helper, so what comes back is what a user of the rule would see.
//
// A KILLED RUN IS NOT AN ANSWER. When `timeoutMs` expires the child is killed
// with SIGKILL and the run returns no messages at all — a run that printed
// nothing yet is not reported as "nothing found".

import { spawn } from "node:child_process";
import { copyFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { ensureDir, writeFileAtomic } from "@md-code/utils/fs";

import { copySheet, listFiles, removeTree } from "./files";
import { readLintJson } from "./parse";
import type { RunReportFile, RunReportMessage, SheetMessage, SheetRerun, SheetRun, SheetRunOptions } from "./types";

/** The two files the run itself writes; they are never counted as output. */
const GENERATED: readonly string[] = ["eslint.config.cjs", "sheet-eslint.config.cjs"];

/** The name suffix that keeps two runs in one millisecond apart. */
let serial = 0;

/** The wrapper config: a plain export, or a function of the caller's options. */
const wrapperOf = (ruleOptions: readonly unknown[] | undefined): string => {
	const argument = ruleOptions === undefined ? "undefined" : JSON.stringify(ruleOptions);

	return `const base = require("./sheet-eslint.config.cjs"); module.exports = typeof base === "function" ? base(${argument}) : base;`;
};

interface ChildRun {
	exitCode: number | null;
	stdout: string;
	stderr: string;
	timedOut: boolean;
	durationMs: number;
}

/** Start the CLI on the copy and collect both streams until the child closes. */
const runCli = (input: { eslintDir: string; runDir: string; patterns: readonly string[]; timeoutMs: number }): Promise<ChildRun> => {
	const startedAt = Date.now();
	const script = join(input.eslintDir, "bin", "eslint.js");
	const argv = [script, "--no-warn-ignored", "-c", "eslint.config.cjs", "-f", "json", ...input.patterns];

	return new Promise<ChildRun>((resolve, reject) => {
		const child = spawn(process.execPath, argv, { cwd: input.runDir, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
		let stdout = "";
		let stderr = "";
		let timedOut = false;
		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => {
			stdout += chunk;
		});
		child.stderr.on("data", (chunk: string) => {
			stderr += chunk;
		});
		const timer = setTimeout(() => {
			timedOut = true;
			child.kill("SIGKILL");
		}, input.timeoutMs);
		child.on("error", (error) => {
			clearTimeout(timer);
			reject(error);
		});
		child.on("close", (exitCode) => {
			clearTimeout(timer);
			resolve({ exitCode, stdout, stderr, timedOut, durationMs: Date.now() - startedAt });
		});
	});
};

/**
 * Copy the named files out of the run folder; a source the run never wrote is
 * skipped in silence, so a copy-out name that does not apply to a sheet costs
 * nothing.
 */
const copyOutFiles = async (runDir: string, items: readonly { from: string; to: string }[]): Promise<Record<string, string>> => {
	const copied: Record<string, string> = {};
	for (const item of items) {
		ensureDir(dirname(item.to));
		try {
			await copyFile(join(runDir, item.from), item.to);
			copied[item.from] = item.to;
		} catch {
			// No source in this run: the name is left out of the map.
		}
	}

	return copied;
};

/** One kept message in the shape `eslint --format json` writes it. */
const asReportMessage = (message: SheetMessage, ruleId: string): RunReportMessage => ({
	ruleId,
	severity: message.severity,
	line: message.line ?? 1,
	column: message.column ?? 1,
	...(message.messageId === null ? {} : { messageId: message.messageId }),
	message: message.message,
});

/** The kept messages grouped per file: the report the page model reads a sheet by. */
const reportOf = (messages: readonly SheetMessage[], ruleId: string): readonly RunReportFile[] => {
	const files: { filePath: string; messages: RunReportMessage[] }[] = [];
	for (const message of messages) {
		const last = files[files.length - 1];
		const entry = asReportMessage(message, ruleId);
		if (last === undefined || last.filePath !== message.path) {
			files.push({ filePath: message.path, messages: [entry] });
			continue;
		}
		last.messages.push(entry);
	}

	return files.map((file) => ({ filePath: file.filePath, messages: Object.freeze(file.messages) }));
};

/** The second pass over the same folder: remove the listed files, lint again, keep the index. */
const runAgain = async (options: SheetRunOptions, runDir: string): Promise<SheetRerun> => {
	const rerun = options.rerun ?? { removed: [] };
	for (const removed of rerun.removed) await rm(join(runDir, removed), { force: true });
	const second = await runCli({ eslintDir: options.eslintDir, runDir, patterns: options.patterns, timeoutMs: options.timeoutMs });
	const summary = second.timedOut
		? { lintedFiles: 0, messages: [], otherRuleMessages: 0 }
		: readLintJson({ stdout: second.stdout, stderr: second.stderr, ruleId: options.ruleId, runDir });

	return {
		lintedFiles: summary.lintedFiles,
		messages: summary.messages,
		messagesAsReport: reportOf(summary.messages, options.ruleId),
		otherRuleMessages: summary.otherRuleMessages,
		stderr: second.stderr,
		timedOut: second.timedOut,
	};
};

/** Copy one sheet, lint the copy, read the output, copy files out and clean up. */
const runReferenceSheet = async (options: SheetRunOptions): Promise<SheetRun> => {	ensureDir(options.workDir);
	serial += 1;
	const runDir = join(options.workDir, `${basename(options.sheetDir)}-${Date.now()}-${serial}`);
	const sheetFiles = new Set(await copySheet(options.sheetDir, runDir));
	await copyFile(options.configFile, join(runDir, "sheet-eslint.config.cjs"));
	writeFileAtomic(join(runDir, "eslint.config.cjs"), wrapperOf(options.ruleOptions));
	const cli = await runCli({ eslintDir: options.eslintDir, runDir, patterns: options.patterns, timeoutMs: options.timeoutMs });
	const summary = cli.timedOut
		? { lintedFiles: 0, messages: [], otherRuleMessages: 0 }
		: readLintJson({ stdout: cli.stdout, stderr: cli.stderr, ruleId: options.ruleId, runDir });
	const rerun = options.rerun === undefined ? null : await runAgain(options, runDir);
	const artifacts = listFiles(runDir).filter((file) => !sheetFiles.has(file) && !GENERATED.includes(file));
	const copiedOut = await copyOutFiles(runDir, options.copyOut ?? []);
	const cleanedUp = await removeTree(runDir);

	return Object.freeze({
		runDir,
		cleanedUp,
		timedOut: cli.timedOut,
		exitCode: cli.exitCode,
		durationMs: cli.durationMs,
		lintedFiles: summary.lintedFiles,
		messages: summary.messages,
		messagesAsReport: reportOf(summary.messages, options.ruleId),
		otherRuleMessages: summary.otherRuleMessages,
		stderr: cli.stderr,
		artifacts: Object.freeze(artifacts),
		copiedOut: Object.freeze(copiedOut),
		rerun: rerun === null ? null : Object.freeze(rerun),
	});
};

export { runReferenceSheet };
