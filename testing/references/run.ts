// ── ONE SHEET, COPIED AND LINTED ────────────────────────────────────────────
//
// A sheet folder plus a config go into a fresh `mkdtempSync` folder under
// `os.tmpdir()`; the real CLI is started on the copy, its JSON is read for the
// caller's rule, and the copy is removed whatever happens — pass or fail.
// Nothing from the linted package is imported: the process boundary is the whole
// point of the helper, so what comes back is what a user of the rule would see.
//
// A KILLED RUN IS NOT AN ANSWER. When `timeoutMs` expires the child is killed
// with SIGKILL and the run returns no messages at all — a run that printed
// nothing yet is not reported as "nothing found".

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { ensureDir, writeFileAtomic } from "@md-code/utils/fs";

import { copySheet, listFiles, removeTree, sheetIgnoresOf } from "./files";
import type { SheetIgnores } from "./files";
import { readLintJson } from "./parse";
import type { RunReportFile, RunReportMessage, SheetMessage, SheetRerun, SheetRun, SheetRunOptions } from "./types";

/** The two files the run itself writes; they are never counted as output. */
const GENERATED: readonly string[] = ["eslint.config.cjs", "sheet-eslint.config.cjs"];

/**
 * The module search path of the temp run: every `node_modules` from the test's
 * working directory up to the filesystem root, plus an inherited `NODE_PATH`.
 * The generated config lives outside the repository, so its `require` calls
 * need this to find the product package, the plugin and the TS parser.
 */
const nodePathOf = (): string => {
	const paths: string[] = [];
	let dir = process.cwd();
	for (;;) {
		const candidate = join(dir, "node_modules");
		if (existsSync(candidate)) paths.push(candidate);
		const parent = dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	const inherited = process.env["NODE_PATH"];
	if (inherited !== undefined && inherited !== "") paths.push(inherited);

	return paths.join(delimiter);
};

/**
 * The wrapper config: a plain export, or a function of the caller's options and sheet
 * ignores. The ignores the sheet declares become the run flat config's global
 * `ignores` — ESLint's own file selection — so a sheet that brings its own config
 * keeps the same ignore handling as the generated one.
 */
const wrapperOf = (ruleOptions: readonly unknown[] | undefined, sheetIgnores: SheetIgnores): string => {
	const argument = ruleOptions === undefined ? "undefined" : JSON.stringify(ruleOptions);
	const ignores = JSON.stringify({ ignores: sheetIgnores.ignores });

	return `const base = require("./sheet-eslint.config.cjs");
const ruleOptionsArg = ${argument};
const sheetIgnores = ${ignores};
const resolved = typeof base === "function" ? base(ruleOptionsArg, sheetIgnores) : base;
const list = Array.isArray(resolved) ? resolved : [resolved];
const patterns = Array.isArray(sheetIgnores?.ignores) ? sheetIgnores.ignores : [];
module.exports = patterns.length > 0 ? [{ ignores: patterns }, ...list] : list;`;
};

interface ChildRun {
	exitCode: number | null;
	stdout: string;
	stderr: string;
	timedOut: boolean;
	durationMs: number;
}

/** Start the CLI on the copy and collect both streams until the child closes. */
const runCli = (input: {
	eslintDir: string;
	runDir: string;
	patterns: readonly string[];
	timeoutMs: number;
	env: NodeJS.ProcessEnv;
}): Promise<ChildRun> => {
	const startedAt = Date.now();
	const script = join(input.eslintDir, "bin", "eslint.js");
	const argv = [script, "--no-warn-ignored", "-c", "eslint.config.cjs", "-f", "json", ...input.patterns];

	return new Promise<ChildRun>((resolve, reject) => {
		const child = spawn(process.execPath, argv, { cwd: input.runDir, env: input.env, stdio: ["ignore", "pipe", "pipe"] });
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

/** The rule ids a run keeps: one id or a list, as one set. */
const ruleIdsOf = (ruleId: string | readonly string[]): ReadonlySet<string> =>
	new Set(typeof ruleId === "string" ? [ruleId] : ruleId);

/** One kept message in the shape `eslint --format json` writes it. */
const asReportMessage = (message: SheetMessage, fallbackRuleId: string): RunReportMessage => ({
	ruleId: message.ruleId ?? fallbackRuleId,
	severity: message.severity,
	line: message.line ?? 1,
	column: message.column ?? 1,
	...(message.messageId === null ? {} : { messageId: message.messageId }),
	message: message.message,
});

/** The kept messages grouped per file: the report the page model reads a sheet by. */
const reportOf = (messages: readonly SheetMessage[], fallbackRuleId: string): readonly RunReportFile[] => {
	const files: { filePath: string; messages: RunReportMessage[] }[] = [];
	for (const message of messages) {
		const last = files[files.length - 1];
		const entry = asReportMessage(message, fallbackRuleId);
		if (last === undefined || last.filePath !== message.path) {
			files.push({ filePath: message.path, messages: [entry] });
			continue;
		}
		last.messages.push(entry);
	}

	return files.map((file) => ({ filePath: file.filePath, messages: Object.freeze(file.messages) }));
};

/** The one rule id a report falls back to when a message carries none. */
const primaryRuleId = (ruleId: string | readonly string[]): string => (typeof ruleId === "string" ? ruleId : (ruleId[0] ?? ""));

/** The second pass over the same folder: remove the listed files, lint again, keep the index. */
const runAgain = async (options: SheetRunOptions, runDir: string, env: NodeJS.ProcessEnv): Promise<SheetRerun> => {
	const rerun = options.rerun ?? { removed: [] };
	for (const removed of rerun.removed) await rm(join(runDir, removed), { force: true });
	const second = await runCli({ eslintDir: options.eslintDir, runDir, patterns: options.patterns, timeoutMs: options.timeoutMs, env });
	const summary = second.timedOut
		? { lintedFiles: 0, messages: [], otherRuleMessages: 0 }
		: readLintJson({ stdout: second.stdout, stderr: second.stderr, ruleIds: ruleIdsOf(options.ruleId), runDir });

	return {
		lintedFiles: summary.lintedFiles,
		messages: summary.messages,
		messagesAsReport: reportOf(summary.messages, primaryRuleId(options.ruleId)),
		otherRuleMessages: summary.otherRuleMessages,
		stderr: second.stderr,
		timedOut: second.timedOut,
	};
};

/** Copy one sheet into a fresh temp folder, lint the copy, copy out, remove the folder. */
const runReferenceSheet = async (options: SheetRunOptions): Promise<SheetRun> => {
	const runDir = mkdtempSync(join(tmpdir(), "md-code-run-"));
	try {
		const env: NodeJS.ProcessEnv = { ...process.env, NODE_PATH: nodePathOf() };
		const sheetFiles = new Set(await copySheet(options.sheetDir, runDir));
		const sheetIgnores = sheetIgnoresOf(runDir);
		const ownConfig = join(options.sheetDir, "eslint.config.cjs");
		// A sheet that brings its own `eslint.config.cjs` wins over the generated config;
		// both are wrapped the same way so the sheet's declared ignores keep working.
		await copyFile(existsSync(ownConfig) ? ownConfig : options.configFile, join(runDir, "sheet-eslint.config.cjs"));
		writeFileAtomic(join(runDir, "eslint.config.cjs"), wrapperOf(options.ruleOptions, sheetIgnores));
		const cli = await runCli({ eslintDir: options.eslintDir, runDir, patterns: options.patterns, timeoutMs: options.timeoutMs, env });
		const summary = cli.timedOut
			? { lintedFiles: 0, messages: [], otherRuleMessages: 0 }
			: readLintJson({ stdout: cli.stdout, stderr: cli.stderr, ruleIds: ruleIdsOf(options.ruleId), runDir });
		const rerun = options.rerun === undefined ? null : await runAgain(options, runDir, env);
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
			messagesAsReport: reportOf(summary.messages, primaryRuleId(options.ruleId)),
			otherRuleMessages: summary.otherRuleMessages,
			stderr: cli.stderr,
			artifacts: Object.freeze(artifacts),
			copiedOut: Object.freeze(copiedOut),
			rerun: rerun === null ? null : Object.freeze(rerun),
		});
	} catch (error) {
		await removeTree(runDir);
		throw error;
	}
};

export { runReferenceSheet };
