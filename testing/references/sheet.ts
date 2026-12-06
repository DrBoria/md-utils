// ── HOLDING A SHEET AGAINST A RUN ───────────────────────────────────────────
//
// A key is `path:line:code`, where the code is the message id the rule gave or,
// when it gave none, the text it printed. The comparison is on multisets: a key
// the run printed twice and the sheet demands once is one extra, and a key the
// sheet demands twice and the run printed once is one missing.
//
// A GROUP IS ONE FINDING. A sheet that states `members` says that ONE message of
// the rule sits at the anchor's place, names every member by file and line
// (order not checked) and states the group's code; and that no other message of
// the rule is printed in the sheet — a pair inside the group is not a finding of
// its own.

import type { SheetDiff, SheetExpectation, SheetMessage, SheetRun } from "./types";

/** One key as `path:line:code`. */
const keyOf = (path: string, line: number | null, code: string): string => `${path}:${line}:${code}`;

/** One place as `path:line`. */
const placeOf = (path: string, line: number): string => `${path}:${line}`;

/** The key of one printed message: its id when the rule gave one, else its text. */
const keyOfMessage = (message: SheetMessage): string => keyOf(message.path, message.line, message.messageId ?? message.message);

const order = (left: string, right: string): number => left.localeCompare(right);

/** The keys of every message a run kept, in run order. */
const sheetKeys = (run: SheetRun): readonly string[] => run.messages.map(keyOfMessage);

/** How a run's messages read in a failure message: `path:line:code`, comma-separated. */
const printedOf = (run: SheetRun): string =>
	run.messages.length === 0
		? "no message of the rule"
		: run.messages.map((message) => `${placeOf(message.path, message.line ?? 0)}:${message.messageId ?? "text"}`).join(", ");

/** One group message's answer: the message it matched, the disagreements and its index in the run. */
interface GroupOutcome {
	/** The matched message, when exactly one matched. */
	readonly message: SheetMessage | undefined;
	/** The failure text when no single message holds the group, `null` when one does. */
	readonly missing: string | null;
	/** Human-readable disagreements between the message's text and the members. */
	readonly found: readonly string[];
}

/** The line a group message opens with. */
const GROUP_HEAD = "Group of duplicates:";

/** What a group message's text states: the files it joins and how many connections. */
interface GroupShape {
	readonly connections: number;
	readonly paths: ReadonlySet<string>;
}

/**
 * Read a group message's shape, or `null` when it is not one:
 *
 *   Group of duplicates:
 *     src/a.ts ↔ src/b.ts
 *       Properties — id a.ts:4 ↔ b.ts:4; title a.ts:5 ↔ b.ts:5
 *
 * Every connection is one pair of files; every category line is a label and at
 * least one `name file:line ↔ file:line` item.
 */
const groupShapeOf = (text: string): GroupShape | null => {
	const lines = text.split("\n");
	if (lines[0] !== GROUP_HEAD) return null;
	const paths = new Set<string>();
	let connections = 0;
	for (const line of lines.slice(1)) {
		if (line.trim() === "") continue;
		if (line.startsWith("    ")) {
			const body = line.slice(4);
			const dash = body.indexOf(" — ");
			if (dash <= 0) return null;
			for (const item of body.slice(dash + 3).split("; ")) {
				if (!/^.*\s+\S+:[0-9]+\s*↔\s*\S+:[0-9]+$/.test(item.trim())) return null;
			}
			continue;
		}
		if (!line.startsWith("  ")) return null;
		const body = line.slice(2);
		const arrow = body.indexOf(" ↔ ");
		if (arrow <= 0) return null;
		const left = body.slice(0, arrow);
		const right = body.slice(arrow + 3);
		if (left === "" || right === "") return null;
		paths.add(left);
		paths.add(right);
		connections += 1;
	}

	return connections > 0 ? { connections, paths } : null;
};

/**
 * Hold ONE message of the rule against one group the sheet demands: the message
 * sits at the anchor's place, carries the group's code, and names every member
 * by file and line. The order of the members is not checked.
 */
const holdGroup = (run: SheetRun, entry: SheetExpectation): GroupOutcome => {
	const members = entry.members ?? [];
	const where = placeOf(entry.path, entry.line ?? 0);
	const demand = `expected exactly one \`${entry.code}\` message at ${where} listing ${String(members.length)} member(s), got`;
	if (members.length === 0) {
		return { message: undefined, missing: `${where}: ${demand} a sheet with no member`, found: [] };
	}
	const candidates = run.messages.filter(
		(message) =>
			message.messageId === entry.code &&
			message.path === entry.path &&
			(entry.line === null || message.line === entry.line),
	);
	if (candidates.length !== 1) {
		return {
			message: undefined,
			missing: `${where}: ${demand} ${String(candidates.length)} — the rule printed ${printedOf(run)}`,
			found: [],
		};
	}
	const [matched] = candidates;
	if (matched === undefined) return { message: undefined, missing: `${where}: ${demand} none`, found: [] };

	const text = matched.message;
	const found: string[] = [];
	const shape = groupShapeOf(text);
	if (shape === null) {
		found.push(`${where}: the message is not in the group format: «${text.slice(0, 300)}»`);

		return { message: matched, missing: null, found };
	}
	const wanted = [entry.path, ...members.map((member) => member.path)];
	for (const path of Array.from(new Set(wanted))) {
		if (shape.paths.has(path)) continue;
		found.push(`${where}: \`${path}\` is not named by any connection of the message: «${text.slice(0, 300)}»`);
	}

	return { message: matched, missing: null, found };
};

/** Hold a run against what a sheet demands; a missing entry never becomes a pass. */
const diffSheet = (run: SheetRun, expected: readonly SheetExpectation[]): SheetDiff => {
	const unmatched = [...run.messages];
	const missing: string[] = [];
	const severityMismatch: string[] = [];
	const members: string[] = [];
	for (const entry of expected) {
		const key = keyOf(entry.path, entry.line, entry.code);
		if (entry.members !== undefined) {
			const outcome = holdGroup(run, entry);
			if (outcome.message !== undefined) {
				const at = unmatched.indexOf(outcome.message);
				if (at >= 0) unmatched.splice(at, 1);
				if (entry.severity !== undefined && outcome.message.severity !== entry.severity) severityMismatch.push(key);
			}
			if (outcome.missing !== null) missing.push(outcome.missing);
			members.push(...outcome.found);
			continue;
		}
		const index = unmatched.findIndex((message) => keyOfMessage(message) === key);
		if (index === -1) {
			missing.push(key);
			continue;
		}
		const [matched] = unmatched.splice(index, 1);
		if (entry.severity !== undefined && matched !== undefined && matched.severity !== entry.severity) severityMismatch.push(key);
	}
	const unexpected = unmatched.map(keyOfMessage);
	const found = [...members].sort(order);

	return {
		ok: missing.length === 0 && unexpected.length === 0 && severityMismatch.length === 0 && found.length === 0,
		missing: missing.sort(order),
		unexpected: unexpected.sort(order),
		severityMismatch: severityMismatch.sort(order),
		members: found,
	};
};

export { diffSheet, sheetKeys };
