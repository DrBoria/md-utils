import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { forgetIndexes, openIndexSection, planSection, toolFingerprint, writeSection } from "../node/index-cache";
import type { Json } from "../node/index-cache";

// ── FOUR TOOLS, ONE RECORD (CONFIG-INDEX 0) ────────────────────────────────
//
// The four `md-code` tools all warm ONE file index, and every record in it carries
// one section per tool (`x: { utils, components, fa, … }`). So the questions these
// tests pin are the ones a workspace lives or dies by:
//
//   * does a tool's write keep the sections it does not own (each CLI is a separate
//     process, so "kept" means "still on disk and still readable"),
//   * does every tool still accept the record after another tool rewrote it,
//   * and does an order of the four runs matter at all.
//
// A section is accepted only when the fingerprint matches exactly — version, config
// hash, code hash — so a rule and the CLI that warmed for it agree only if both
// compute the SAME fingerprint. That is what makes a mismatch a "not built" report
// on every file rather than a stale answer, and it is tested here from the shared
// module's side (the tools' own suites test their fingerprint inputs).

const INDEX = ".turbo/md-code/file-index.jsonl";

type Tool = { name: string; sections: string[] };

// The section names the four tools actually write, verbatim.
const TOOLS: readonly Tool[] = [
	{ name: "utils-uniqueness", sections: ["utils"] },
	{ name: "component-uniqueness", sections: ["component-names", "components"] },
	{ name: "entities-uniqueness", sections: ["entities"] },
	{ name: "follow-architecture", sections: ["fa", "fa-peers", "fa-out"] },
];

const roots: string[] = [];
const workspace = (): string => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "utils-coexist-"));
	roots.push(root);
	fs.mkdirSync(path.join(root, "src"), { recursive: true });
	fs.writeFileSync(path.join(root, "src", "a.ts"), "export const a = 1;\n");

	return root;
};

const fileOf = (root: string): string => path.join(root, "src", "a.ts");
const indexFile = (root: string): string => path.join(root, INDEX);

afterEach(() => {
	forgetIndexes();
	for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
	roots.length = 0;
});

const open = (root: string) => {
	const opened = openIndexSection({ root, option: indexFile(root) });
	if (opened === null) throw new Error("the index did not open");

	return opened;
};

const fingerprint = (tool: Tool, codeHash = `code-${tool.name}`): string => toolFingerprint({ version: "1.0.0", configHash: "-", codeHash });

// One tool's whole visit, the way its CLI does it: plan its sections (the index stats
// the file), then write the facts of the ones that are not answerable. Every tool visits
// with its OWN fingerprint, and forgets the process between visits — a real CLI is
// another process that reads the file from disk.
const visit = (root: string, tool: Tool): void => {
	const opened = open(root);
	const toolSig = fingerprint(tool);
	for (const name of tool.sections) {
		const planned = planSection<Json>({ index: opened.handle, name, v: 1, tool: toolSig, files: [fileOf(root)] });
		if (planned.cached.size > 0 && planned.stale.length === 0) continue;
		writeSection<Json>({
			index: opened.handle,
			file: opened.file,
			name,
			v: 1,
			tool: toolSig,
			entries: [{ path: fileOf(root), facts: [name], stamp: planned.stamps?.get(fileOf(root)) }],
		});
	}
	forgetIndexes();
};

// What a rule of that tool sees: its sections all answer for the file.
const ready = (root: string, tool: Tool, codeHash?: string): boolean => {
	const opened = open(root);
	const toolSig = fingerprint(tool, codeHash);

	return tool.sections.every((name) => {
		const planned = planSection<Json>({ index: opened.handle, name, v: 1, tool: toolSig, files: [fileOf(root)] });

		return planned.cached.size === 1 && planned.stale.length === 0;
	});
};

// The record as the next process reads it: the raw line, so nothing of the write path
// is trusted to tell us what it wrote.
const recordOf = (root: string): { x?: { [key: string]: Json } } => {
	const relative = path.relative(root, fileOf(root)).split(path.sep).join("/");
	const lines = fs
		.readFileSync(indexFile(root), "utf8")
		.split("\n")
		.filter((line) => line.includes(`"${relative}"`));

	return JSON.parse(lines[lines.length - 1]) as { x?: { [key: string]: Json } };
};

const ALL_SECTIONS = TOOLS.flatMap((tool) => tool.sections);

describe("the four tools share one record", () => {
	it("every tool still answers after all four have written, in the order they run", () => {
		const root = workspace();
		for (const tool of TOOLS) visit(root, tool);
		for (const tool of TOOLS) expect([tool.name, ready(root, tool)]).toEqual([tool.name, true]);
	});

	it("keeps every section on disk — each write leaves the other tools' facts alone", () => {
		const root = workspace();
		for (const tool of TOOLS) visit(root, tool);
		expect(Object.keys(recordOf(root).x ?? {}).sort()).toEqual([...ALL_SECTIONS].sort());
	});

	it("does not depend on which tool wrote last", () => {
		const root = workspace();
		for (const tool of [...TOOLS].reverse()) visit(root, tool);
		for (const tool of TOOLS) expect([tool.name, ready(root, tool)]).toEqual([tool.name, true]);
		expect(Object.keys(recordOf(root).x ?? {}).sort()).toEqual([...ALL_SECTIONS].sort());
	});

	it("a second visit of the same tool writes nothing — the record is already answerable", () => {
		const root = workspace();
		visit(root, TOOLS[0]);
		const before = fs.readFileSync(indexFile(root), "utf8");
		visit(root, TOOLS[0]);
		expect(fs.readFileSync(indexFile(root), "utf8")).toBe(before);
	});

	// The other half of the contract, and the reason a CLI and a rule have to be built
	// the same way: the fingerprint is exact. Another build of the same tool is refused,
	// so it can never answer from records it did not write — and the workspace says
	// "not built" instead of answering with somebody else's facts.
	it("refuses a section written by another build of the same tool", () => {
		const root = workspace();
		visit(root, TOOLS[0]);
		expect(ready(root, TOOLS[0])).toBe(true);
		expect(ready(root, TOOLS[0], "code-something-else")).toBe(false);
	});

	// One tool's absence is not another tool's problem: a workspace where only the
	// architecture run has warmed is cold for the three uniqueness rules and nothing
	// more — which is the report each rule has to produce, per section.
	it("is cold for the tools that have not written yet", () => {
		const root = workspace();
		visit(root, TOOLS[3]);
		expect(ready(root, TOOLS[3])).toBe(true);
		for (const tool of TOOLS.slice(0, 3)) expect([tool.name, ready(root, tool)]).toEqual([tool.name, false]);
	});
});
