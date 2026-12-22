// ── WHAT ONE RUN HANDS BACK ─────────────────────────────────────────────────
//
// Options in, one record out: the copy folder, the messages the linter printed
// for the caller's rule, what the run left behind and whether the copy was
// removed. No name here is a product name — the rule id arrives as an argument
// and only the caller knows what its messages mean.

/** One run of the linter CLI over a copied folder of sheet files. */
export interface SheetRunOptions {
	/** Absolute; the folder that holds the sheet files. It is only ever read. */
	sheetDir: string;
	/** Absolute; the eslint package folder (it holds `bin/eslint.js`). */
	eslintDir: string;
	/** Absolute; copied into the run folder as `sheet-eslint.config.cjs`. */
	configFile: string;
	/** Arguments handed to a config that exports a function. */
	ruleOptions?: readonly unknown[];
	/** Targets linted inside the run folder, e.g. `["."]`. */
	patterns: readonly string[];
	/** Messages of this rule id (or these rule ids) are kept; every other rule counts as foreign. */
	ruleId: string | readonly string[];
	/** The child is SIGKILLed when this many milliseconds pass. */
	timeoutMs: number;
	/** Files copied out of the run folder before it is removed. */
	copyOut?: readonly { from: string; to: string }[];
	/**
	 * After the first pass, remove `patterns` from the folder, lint again over
	 * the SAME folder, and return the second pass. The index the first pass wrote
	 * stays — a cold pass builds it, a warm pass reuses it — so the caller gets
	 * both answers and can hold the two against each other.
	 */
	rerun?: {
		/** The files to remove before the second pass, POSIX paths relative to the run folder. */
		removed: readonly string[];
	};
}

/** One message of the linted rule, with its place in the run folder. */
export interface SheetMessage {
	/** The id of the rule that printed the message. */
	ruleId: string | null;
	/** POSIX path relative to the run folder. */
	path: string;
	/** The line the message starts on, when the linter stated one. */
	line: number | null;
	/** The column the message starts at, when the linter stated one. */
	column: number | null;
	/** The line the message ends on, when the linter stated one. */
	endLine: number | null;
	/** The column the message ends at, when the linter stated one. */
	endColumn: number | null;
	/** 1 is a warning, 2 is an error. */
	severity: 1 | 2;
	/** The id the rule gave the message, when it gave one. */
	messageId: string | null;
	/** The text the linter printed. */
	message: string;
}

/** One message of one file as `eslint --format json` writes it. */
export interface RunReportMessage {
	/** The id of the rule that printed it. */
	ruleId: string;
	/** 1 is a warning, 2 is an error. */
	severity: 1 | 2;
	/** The 1-based line the message starts on. */
	line: number;
	/** The 1-based column the message starts at. */
	column: number;
	/** The id the rule gave the message, when it gave one. */
	messageId?: string;
	/** The text the linter printed. */
	message: string;
}

/** One file of an `eslint --format json` report. */
export interface RunReportFile {
	/** POSIX path relative to the run folder. */
	filePath: string;
	/** The messages of that file. */
	messages: readonly RunReportMessage[];
}

/** One message of the linter of a SECOND pass, in the shape of the first pass's kept messages. */
export interface SheetRerun {
	/** How many results the second pass printed, one per linted file. */
	lintedFiles: number;
	/** The messages of the caller's rule on the second pass, ordered as the first pass orders them. */
	messages: readonly SheetMessage[];
	/** The same second-pass messages, grouped per file the way `eslint --format json` writes them. */
	messagesAsReport: readonly RunReportFile[];
	/** How many messages of other rules the second pass printed. */
	otherRuleMessages: number;
	/** Everything the second child wrote to its error stream. */
	stderr: string;
	/** Whether the second child was killed when `timeoutMs` expired. */
	timedOut: boolean;
}

/** What one whole run did: its folder, its messages and what it left behind. */
export interface SheetRun {
	/** Absolute path of the temp run folder, removed before the run returns. */
	runDir: string;
	/** Whether the temp run folder was removed after the run. */
	cleanedUp: boolean;
	/** Whether the child was killed when `timeoutMs` expired. */
	timedOut: boolean;
	/** The exit code of the child, or null when a signal ended it. */
	exitCode: number | null;
	/** Milliseconds the linter process ran. */
	durationMs: number;
	/** How many results the linter printed, one per linted file. */
	lintedFiles: number;
	/** The messages of the caller's rule, in path, line, column, text order. */
	messages: readonly SheetMessage[];
	/** The same messages, grouped per file the way `eslint --format json` writes them. */
	messagesAsReport: readonly RunReportFile[];
	/** How many messages of other rules the run printed. */
	otherRuleMessages: number;
	/** Everything the child wrote to its error stream. */
	stderr: string;
	/** Files the run created beside the copy, POSIX-relative and sorted. */
	artifacts: readonly string[];
	/** Each `copyOut` name that was copied, mapped to its destination. */
	copiedOut: Readonly<Record<string, string>>;
	/** The second pass over the same folder, or null when the run asked only for one pass. */
	rerun: SheetRerun | null;
}

/** One other member of a group: its name and the place its declaration sits. */
export interface SheetMember {
	/** The entity name the message states. */
	name: string;
	/** POSIX path relative to the run folder. */
	path: string;
	/** The line of the member's declaration. */
	line: number;
}

/** One message a sheet demands: a file, a line and a code, plus its severity. */
export interface SheetExpectation {
	/** POSIX path relative to the run folder, as the message states it. */
	path: string;
	/** The line the sheet expects, or null when the sheet states none. */
	line: number | null;
	/** The message id or text the sheet expects. */
	code: string;
	/** The rule id the finding belongs to, when the sheet names one (multi-rule sheets). */
	rule?: string;
	/** The confidence the message text must state, compared to two decimals when the sheet names one. */
	confidence?: number;
	/** The severity the sheet demands, when it demands one. */
	severity?: 1 | 2;
	/**
	 * Every OTHER member of a group the message must list, at least two. A sheet
	 * that states members is held three ways: the message text names each of them
	 * at its own place, no member's declaration carries a message of its own, and
	 * the run printed this code exactly once.
	 */
	members?: readonly SheetMember[];
}

/** What holding a sheet against a run found. */
export interface SheetDiff {
	/** True when nothing is missing, nothing is extra, no severity, confidence or group disagrees. */
	ok: boolean;
	/** Keys the sheet demands that the run did not print. */
	missing: readonly string[];
	/** Keys the run printed that the sheet does not demand. */
	unexpected: readonly string[];
	/** Keys both sides hold with different severities. */
	severityMismatch: readonly string[];
	/** Keys whose printed confidence differs from the confidence the sheet demands. */
	confidenceMismatch: readonly string[];
	/** Human-readable disagreements between a group's message and the members the sheet states. */
	members: readonly string[];
}
