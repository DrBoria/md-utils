// ── THE LINTER'S JSON, READ AS PLAIN DATA ───────────────────────────────────
//
// The child prints one JSON array, one entry per linted file. Nothing here knows
// a rule: the id (or the set of ids) arrives as an argument and decides which
// messages are kept and which are only counted. Every kept message carries its
// rule id — a sheet of several rules compares findings by rule as well as by
// place. The text is narrowed field by field, so a shape the linter never prints
// is an error, not a quiet zero.

import { realpathSync } from "node:fs";
import { relative, sep } from "node:path";

import type { SheetMessage } from "./types";

/** What one JSON output says about the caller's rule and the rest. */
interface LintSummary {
	/** How many results the linter printed, one per linted file. */
	lintedFiles: number;
	/** The messages of the caller's rule, sorted. */
	messages: readonly SheetMessage[];
	/** How many messages of other rules the output holds. */
	otherRuleMessages: number;
}

/** One message together with the rule it belongs to. */
interface ParsedMessage {
	ruleId: string | null;
	message: SheetMessage;
}

const NO_JSON = "reference sheet: eslint printed no JSON";

const severityOf = (value: unknown): 1 | 2 => {
	if (value === 1 || value === 2) return value;
	throw new Error(`reference sheet: eslint printed an unknown severity (${String(value)})`);
};

/** The physical spelling of a path when it exists (a symlinked root resolves to the real one). */
const physicalOf = (file: string): string => {
	try {
		return realpathSync.native(file);
	} catch {
		return file;
	}
};

const posixOf = (runDir: string, file: string): string =>
	relative(physicalOf(runDir), physicalOf(file)).split(sep).join("/");

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const compareCount = (left: number | null, right: number | null): number => {
	if (left === right) return 0;
	if (left === null) return -1;
	if (right === null) return 1;

	return left - right;
};

/** One printed message as a keyed record, or null when it carries no text. */
const messageOf = (raw: unknown, runDir: string, filePath: string): ParsedMessage | null => {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
	const record = raw as Record<string, unknown>;
	if (typeof record.message !== "string") return null;

	const ruleId = typeof record.ruleId === "string" ? record.ruleId : null;
	return {
		ruleId,
		message: {
			ruleId,
			path: posixOf(runDir, filePath),
			line: typeof record.line === "number" && Number.isFinite(record.line) ? record.line : null,
			column: typeof record.column === "number" && Number.isFinite(record.column) ? record.column : null,
			endLine: typeof record.endLine === "number" && Number.isFinite(record.endLine) ? record.endLine : null,
			endColumn: typeof record.endColumn === "number" && Number.isFinite(record.endColumn) ? record.endColumn : null,
			severity: severityOf(record.severity),
			messageId: typeof record.messageId === "string" ? record.messageId : null,
			message: record.message,
		},
	};
};

/** The printed array, or the error a reader needs when the child printed none. */
const resultsOf = (stdout: string, stderr: string): readonly unknown[] => {
	let parsed: unknown;
	try {
		parsed = JSON.parse(stdout);
	} catch {
		throw new Error(`${NO_JSON}\n${stderr.slice(0, 500)}`);
	}
	if (!Array.isArray(parsed)) throw new Error(`${NO_JSON}\n${stderr.slice(0, 500)}`);

	return parsed;
};

/** Read the child's JSON: the messages of the named rules, and how many other rules printed. */
const readLintJson = (input: { stdout: string; stderr: string; ruleIds: ReadonlySet<string>; runDir: string }): LintSummary => {
	const results = resultsOf(input.stdout, input.stderr);
	const messages: SheetMessage[] = [];
	let otherRuleMessages = 0;
	for (const item of results) {
		if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
		const result = item as Record<string, unknown>;
		if (typeof result.filePath !== "string") continue;
		const printed: readonly unknown[] = Array.isArray(result.messages) ? result.messages : [];
		for (const entry of printed) {
			const parsed = messageOf(entry, input.runDir, result.filePath);
			if (parsed === null) continue;
			if (parsed.ruleId !== null && input.ruleIds.has(parsed.ruleId)) messages.push(parsed.message);
			else otherRuleMessages += 1;
		}
	}
	messages.sort(
		(left, right) =>
			compareText(left.path, right.path) ||
			compareCount(left.line, right.line) ||
			compareCount(left.column, right.column) ||
			compareText(left.ruleId ?? "", right.ruleId ?? "") ||
			compareText(left.message, right.message),
	);

	return { lintedFiles: results.length, messages, otherRuleMessages };
};

export { readLintJson };
