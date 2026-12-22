// ── A REFERENCE SUITE: DISCOVERY, EXPECTATION, CONFIG ───────────────────────
//
// What every product's `tests/references.test.ts` shares: find the sheets under
// the folder the caller names (every folder that holds an `expected.json`), read
// the expectation in the skill's shape, and write the flat config that runs the
// product's rule. One implementation lives here; a product supplies only its own
// module, export and rule names.

import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";

import { writeFileAtomic } from "@md-code/utils/fs";

import type { SheetExpectation, SheetMember } from "./types";

/** One sheet: its folder and its POSIX id relative to the references root. */
export interface ReferenceSheet {
	/** Absolute folder that holds the sheet files and `expected.json`. */
	readonly dir: string;
	/** POSIX path relative to the references root, e.g. `Duplicates/duplicates/structure/same-tree`. */
	readonly id: string;
}

/** One finding as `expected.json` writes it. */
export interface RawExpectedFinding {
	readonly path: string;
	readonly line?: number | null;
	readonly code: string;
	/** Rule id of the finding; named on a sheet whose config enables several rules. */
	readonly rule?: string;
	/** Confidence the message text must state, compared to two decimals. */
	readonly confidence?: number;
	readonly severity?: number | "error" | "warn";
	readonly members?: readonly RawExpectedMember[];
}

/** One group member as `expected.json` writes it. */
export interface RawExpectedMember {
	readonly name?: string;
	readonly path: string;
	readonly line?: number;
}

/** The whole `expected.json` document. */
export interface RawExpectedSheet {
	readonly findings?: readonly RawExpectedFinding[];
	/**
	 * Ask the runner for a second pass over the same folder: `true` lints the same
	 * files again, `{ removed: [...] }` removes the named POSIX files before it.
	 */
	readonly rerun?: boolean | { readonly removed?: readonly string[] };
}

const posixOf = (from: string, to: string): string => relative(from, to).split(sep).join("/");

/** Every folder under `rootDir` that holds an `expected.json`, sorted by POSIX id. */
const listReferenceSheets = (rootDir: string): readonly ReferenceSheet[] => {
	const out: ReferenceSheet[] = [];
	const visit = (dir: string): void => {
		let entries: ReturnType<typeof readdirSync>;
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		if (dir !== rootDir && existsSync(join(dir, "expected.json"))) {
			out.push({ dir, id: posixOf(rootDir, dir) });
			// A nested folder with its own expected.json is its own sheet; it is not
			// searched for further sheets.
			return;
		}
		for (const entry of entries) {
			if (!entry.isDirectory() || entry.name === "node_modules") continue;
			visit(join(dir, entry.name));
		}
	};
	visit(rootDir);

	return out.sort((left, right) => left.id.localeCompare(right.id));
};

/** Read the severity the sheet states as the linter's 1 | 2 (a missing one stays undefined). */
const severityOf = (value: RawExpectedFinding["severity"]): 1 | 2 | undefined => {
	if (value === undefined) return undefined;
	if (value === "error" || value === 2) return 2;
	if (value === "warn" || value === 1) return 1;
	throw new Error(`expected.json: unknown severity ${JSON.stringify(value)} (only error/warn or 2/1)`);
};

const membersOf = (members: readonly RawExpectedMember[] | undefined): readonly SheetMember[] | undefined => {
	if (members === undefined) return undefined;
	return members.map((member) => ({
		name: member.name ?? "",
		path: member.path,
		line: member.line ?? 1,
	}));
};

/**
 * Read one `expected.json` in the skill's shape:
 * `{ "findings": [ { "path", "line", "code", "severity"?, "members"? } ] }`.
 * A missing `findings` array is an error — silence is written `findings: []`.
 */
const readSheetExpectation = (sheetDir: string): readonly SheetExpectation[] => {
	const file = join(sheetDir, "expected.json");
	const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
		throw new Error(`${file}: expected.json must be an object like { "findings": [] }`);
	}
	const record = raw as Record<string, unknown>;
	const findings = record["findings"];
	if (!Array.isArray(findings)) {
		throw new Error(`${file}: expected.json must hold a "findings" array (use "findings": [] for silence)`);
	}
	const out: SheetExpectation[] = [];
	for (const item of findings) {
		if (typeof item !== "object" || item === null || Array.isArray(item)) {
			throw new Error(`${file}: every finding must be an object`);
		}
		const finding = item as RawExpectedFinding;
		if (typeof finding.path !== "string" || typeof finding.code !== "string") {
			throw new Error(`${file}: every finding needs a string "path" and "code"`);
		}
		if (finding.rule !== undefined && typeof finding.rule !== "string") {
			throw new Error(`${file}: "rule" must be a string when stated`);
		}
		if (finding.confidence !== undefined && (typeof finding.confidence !== "number" || !Number.isFinite(finding.confidence))) {
			throw new Error(`${file}: "confidence" must be a finite number when stated`);
		}
		const severity = severityOf(finding.severity);
		const members = membersOf(finding.members);
		const line = finding.line === undefined ? null : finding.line;
		out.push({
			path: finding.path,
			line,
			code: finding.code,
			...(finding.rule === undefined ? {} : { rule: finding.rule }),
			...(finding.confidence === undefined ? {} : { confidence: finding.confidence }),
			...(severity === undefined ? {} : { severity }),
			...(members === undefined ? {} : { members }),
		});
	}

	return out;
};

/**
 * The second pass a sheet asks for in its `expected.json`, or `null` when it asks
 * for one pass only: `"rerun": true` lints the same files again in the same
 * folder; `"rerun": { "removed": [...] }` removes the named POSIX files first.
 */
const readSheetRerun = (sheetDir: string): { readonly removed: readonly string[] } | null => {
	const file = join(sheetDir, "expected.json");
	const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
	const rerun = (raw as Record<string, unknown>)["rerun"];
	if (rerun === undefined || rerun === false) return null;
	if (rerun === true) return { removed: [] };
	if (typeof rerun !== "object" || rerun === null || Array.isArray(rerun)) {
		throw new Error(`${file}: "rerun" must be true, false or { "removed": [string] }`);
	}
	const removed = (rerun as Record<string, unknown>)["removed"];
	if (removed === undefined) return { removed: [] };
	if (!Array.isArray(removed) || !removed.every((item) => typeof item === "string")) {
		throw new Error(`${file}: "rerun.removed" must be an array of POSIX paths`);
	}

	return { removed };
};

/**
 * The rule ids a sheet run keeps: the rules its findings name (a multi-rule
 * sheet), or the caller's single product rule when the findings name none.
 */
const ruleIdsOf = (expected: readonly SheetExpectation[], fallback: string): readonly string[] => {
	const ids = Array.from(new Set(expected.flatMap((entry) => (entry.rule === undefined ? [] : [entry.rule]))));

	return ids.length === 0 ? [fallback] : ids;
};

/**
 * The matcher category a sheet is filed under: `Duplicates/duplicates/<category>/…`,
 * `Duplicates/groupOfDuplicates/<category>/…`, `Duplicates/partials/<category>/…`,
 * `Duplicates/partials/groupOfDuplicates/<category>/…` (and the same under
 * `Non_Duplicates`). `null` when the folder is not one of the product's own
 * categories (a `Fixtures/Index` scenario or a legacy sheet not yet filed).
 */
const categoryOfReferenceSheet = (sheetId: string, categories: readonly string[]): string | null => {
	const parts = sheetId.split("/");
	if (parts.length < 3) return null;
	const side = parts[0];
	if (side !== "Duplicates" && side !== "Non_Duplicates") return null;
	const kind = parts[1];
	let rest: string[];
	if (kind === "partials" && parts[2] === "groupOfDuplicates") rest = parts.slice(3);
	else if (kind === "duplicates" || kind === "groupOfDuplicates" || kind === "partials") rest = parts.slice(2);
	else return null;
	const category = rest[0];
	return category !== undefined && categories.includes(category) ? category : null;
};

/**
 * The weights that isolate ONE matcher category: the category weighs 1, every
 * other category of the product weighs 0. A sheet tests exactly one sign, so its
 * run config puts all of the weight on that sign; the default policy stays the
 * product's own (the three worked examples are checked by the decision probes).
 */
const weightsOfCategory = (categories: readonly string[], focused: string | null): Record<string, number> | null => {
	if (focused === null) return null;

	return Object.fromEntries(categories.map((category) => [category, category === focused ? 1 : 0]));
};

/** What the generated flat config needs to run one product's rule. */
export interface ReferenceConfigSpec {
	/** File name inside the fresh temp folder; `reference-eslint.config.cjs` by default. */
	readonly fileName?: string;
	/** Package that exports the product's `SagaRulePlugin` descriptor. */
	readonly pluginModule: string;
	/** Named export of that descriptor (the product's own descriptor name). */
	readonly pluginExport: string;
	/** Full ESLint rule id the runner filters messages by, e.g. `md/<product-rule>`. */
	readonly ruleId: string;
	/** The rule name inside the plugin bucket (the part after the `/` of `ruleId`). */
	readonly ruleName: string;
	/** Options handed to the rule after `"error"` (the product's policy). */
	readonly ruleOptions?: readonly unknown[];
	/** File patterns the config matches; `["**\/*.ts", "**\/*.tsx"]` by default. */
	readonly files?: readonly string[];
	/** `context.settings` the rule reads (memory, concurrency). */
	readonly settings?: Readonly<Record<string, unknown>>;
	/** Rule severity the flat config states; `"error"` by default. */
	readonly ruleSeverity?: "error" | "warn" | "off";
	/** Parser module; `@typescript-eslint/parser` by default. */
	readonly parserModule?: string;
}

/**
 * Write the flat `eslint.config.cjs` for one product rule into a fresh temp
 * folder (`mkdtempSync` under `os.tmpdir()`): parser, the Saga rule created by
 * `createSagaRule` from the product's plugin export, the settings the rule
 * reads, and the target patterns. Returns the absolute file path, ready to be
 * handed to `runReferenceSheet` as `configFile`; the caller removes
 * `dirname(file)` when the test ends.
 */
const writeReferenceConfig = (spec: ReferenceConfigSpec): string => {
	const dir = mkdtempSync(join(tmpdir(), "md-code-config-"));
	const fileName = spec.fileName ?? "reference-eslint.config.cjs";
	const file = join(dir, fileName);
	const files = spec.files ?? ["**/*.ts", "**/*.tsx"];
	const settings = spec.settings ?? {};
	const options = spec.ruleOptions ?? [];
	const severity = spec.ruleSeverity ?? "error";
	const parserModule = spec.parserModule ?? "@typescript-eslint/parser";
	const pluginKey = spec.ruleId.slice(0, Math.max(0, spec.ruleId.indexOf("/")));
	const body = `"use strict";

// Generated by @md-code/utils/testing/references — one flat config for the
// product rule, loaded from the package's own exports (dist build). The module
// exports a function of the run options; the runner wraps it into the run's own
// eslint.config.cjs, which also carries the sheet's declared ignores.
const parser = require(${JSON.stringify(parserModule)});
const { createSagaRule } = require("@md-code/eslint-plugin/rule/create-saga-rule");
const product = require(${JSON.stringify(spec.pluginModule)});
const rule = createSagaRule(product[${JSON.stringify(spec.pluginExport)}]);
const defaultRuleOptions = ${JSON.stringify(options)};
const defaultSettings = ${JSON.stringify(settings)};

module.exports = (ruleOptionsArg) => {
	const ruleOptions = Array.isArray(ruleOptionsArg) ? ruleOptionsArg : defaultRuleOptions;
	const settings = { ...defaultSettings };
	return [
		{
			files: ${JSON.stringify(files)},
			languageOptions: {
				parser,
				ecmaVersion: 2022,
				sourceType: "module",
				parserOptions: { ecmaFeatures: { jsx: true } },
			},
			plugins: { ${JSON.stringify(pluginKey)}: { rules: { ${JSON.stringify(spec.ruleName)}: rule } } },
			settings,
			rules: { ${JSON.stringify(spec.ruleId)}: [${JSON.stringify(severity)}, ...ruleOptions] },
		},
	];
};
`;
	writeFileAtomic(file, body);

	return file;
};

export {
	categoryOfReferenceSheet,
	listReferenceSheets,
	readSheetExpectation,
	readSheetRerun,
	ruleIdsOf,
	weightsOfCategory,
	writeReferenceConfig,
};
