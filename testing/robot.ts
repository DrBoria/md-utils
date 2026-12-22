// THE ROBOT PATTERN OVER ONE REPORT PAGE: actions a reader performs and facts a
// reader reads, all driven through a generic `PageModel`. This module is
// domain-blind — it holds no test id literal and no product name: the vocabulary
// (test ids, data attributes, tab list, counter keys) arrives from the product's
// page model. A product model therefore passes its own report's contract while
// the actions stay one implementation for every report.

import type { Locator } from "playwright";

import { testIdSelector } from "./page";
import type { PageModel } from "./page";

/** The test ids of one report page, as the product model declares them. */
export interface RobotTestIds {
	readonly page: string;
	readonly tab: (key: string) => string;
	readonly panel: (key: string) => string;
	readonly counter: (key: string) => string;
	readonly thresholds: string;
	readonly tableFindings: string;
	readonly tableFolders: string;
	readonly folderNode: string;
	readonly rowFinding: string;
	readonly cellKind: string;
	readonly cellSeverity: string;
	readonly cellA: string;
	readonly cellB: string;
	readonly cellConfidence: string;
	readonly pairPanel: string;
	readonly pairTitle: string;
	readonly pairLocA: string;
	readonly pairLocB: string;
	readonly memberSwitcher: string;
	readonly memberOption: string;
	readonly memberPrev: string;
	readonly memberNext: string;
	readonly memberLabel: string;
	readonly pairConnections: string;
	readonly pairConnection: string;
	readonly pairCli: string;
	readonly pairHighlight: string;
	readonly pairDetails: string;
}

/** The data attributes of one report page, as the product model declares them. */
export interface RobotAttrs {
	readonly id: string;
	readonly findingId: string;
	readonly kind: string;
	readonly kindCode: string;
	readonly category: string;
	readonly rule: string;
	readonly severity: string;
	readonly confidence: string;
	readonly a: string;
	readonly b: string;
	readonly members: string;
	readonly value: string;
	readonly path: string;
	readonly count: string;
	readonly member: string;
	readonly place: string;
}

/** The vocabulary a product model hands the robot: its report's test ids and names. */
export interface RobotVocabulary {
	readonly testIds: RobotTestIds;
	readonly attrs: RobotAttrs;
	readonly tabs: readonly { readonly key: string; readonly label: string }[];
	readonly counters: readonly string[];
}

/** One row of the Findings table, as a reader sees it and as its data states. */
export interface RobotFindingRow {
	readonly id: string;
	readonly a: string;
	readonly b: string;
	readonly kind: string;
	readonly kindCode: string;
	readonly category: string;
	readonly rule: string;
	readonly severity: string;
	readonly confidence: string;
	readonly cellKind: string;
	readonly cellSeverity: string;
	readonly cellA: string;
	readonly cellB: string;
	readonly cellConfidence: string;
	/** Click the row and wait for the pair panel to open. */
	readonly open: () => Promise<void>;
}

/** One connection line of the open pair, as the page draws it. */
export interface RobotConnection {
	readonly a: string;
	readonly b: string;
	readonly text: string;
}

/** Everything the open pair panel shows. */
export interface RobotPair {
	readonly findingId: string;
	readonly kind: string;
	readonly severity: string;
	readonly title: string;
	readonly locA: string;
	readonly locB: string;
	readonly placeA: string;
	readonly placeB: string;
	readonly connections: readonly RobotConnection[];
	readonly cli: string;
	readonly highlighted: number;
	readonly memberCount: number;
	readonly memberLabel: string;
	readonly details: Readonly<Record<string, string>>;
}

/** One folder row of the By-folder tab. */
export interface RobotFolder {
	readonly path: string;
	readonly count: number;
}

/** One member option of an open group's switcher. */
export interface RobotMember {
	readonly id: string;
	readonly text: string;
}

/** The robot model of one report page. */
export interface ReportRobot {
	/** Load an HTML file and wait for it. */
	open(htmlPath: string): Promise<void>;
	/** The keys of the tabs the page offers, in vocabulary order. */
	tabs(): Promise<readonly string[]>;
	/** The key of the tab that is selected. */
	activeTab(): Promise<string | null>;
	/** Select one tab by key and wait for its panel. */
	openTab(key: string): Promise<void>;
	/** The counters of the Summary tab by key. */
	counters(): Promise<Readonly<Record<string, number>>>;
	/** The folder rows of the By-folder tab. */
	folders(): Promise<readonly RobotFolder[]>;
	findings: {
		/** Every row of the Findings table. */
		rows(): Promise<readonly RobotFindingRow[]>;
		/** The row whose two sides are `a` and `b`, or `null`. */
		row(a: string, b: string): Promise<RobotFindingRow | null>;
	};
	groups: {
		/** The member options of the open group's switcher. */
		members(): Promise<readonly RobotMember[]>;
	};
	pair: {
		/** Open the pair of the row (a, b). */
		open(a: string, b: string): Promise<void>;
		/** Read the open panel in full. */
		read(): Promise<RobotPair>;
		/** How many highlighted marks of the open panel a reader sees. */
		highlighted(): Promise<number>;
		/** Switch a group's right side to the next member. */
		next(): Promise<void>;
		/** Switch a group's right side to the previous member. */
		prev(): Promise<void>;
	};
	/** Write a screenshot into the model's screenshot directory. */
	screenshot(name: string): Promise<void>;
	/** Close the page. */
	close(): Promise<void>;
}

const trimmed = (text: string): string => text.trim();

const NUMBER_OF = (value: string | null): number => {
	const parsed = Number(value);

	return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Build the report robot over one generic page model. `vocabulary` names the
 * test ids and data attributes of the report page this robot drives.
 */
export const createReportRobot = (model: PageModel, vocabulary: RobotVocabulary): ReportRobot => {
	const ids = vocabulary.testIds;
	const attrs = vocabulary.attrs;

	const cellText = async (rowLocator: Locator, testId: string): Promise<string> =>
		trimmed(await rowLocator.locator(testIdSelector(testId)).innerText());

	const openPairOf = async (rowLocator: Locator): Promise<void> => {
		await rowLocator.click();
		await model.waitFor(ids.pairPanel, "visible");
	};

	const readRow = async (rowLocator: Locator): Promise<RobotFindingRow> => {
		const [
			id,
			a,
			b,
			kind,
			kindCode,
			category,
			rule,
			severity,
			confidence,
			cellKind,
			cellSeverity,
			cellA,
			cellB,
			cellConfidence,
		] = await Promise.all([
			rowLocator.getAttribute(attrs.id),
			rowLocator.getAttribute(attrs.a),
			rowLocator.getAttribute(attrs.b),
			rowLocator.getAttribute(attrs.kind),
			rowLocator.getAttribute(attrs.kindCode),
			rowLocator.getAttribute(attrs.category),
			rowLocator.getAttribute(attrs.rule),
			rowLocator.getAttribute(attrs.severity),
			rowLocator.getAttribute(attrs.confidence),
			cellText(rowLocator, ids.cellKind),
			cellText(rowLocator, ids.cellSeverity),
			cellText(rowLocator, ids.cellA),
			cellText(rowLocator, ids.cellB),
			cellText(rowLocator, ids.cellConfidence),
		]);

		return {
			id: id ?? "",
			a: a ?? "",
			b: b ?? "",
			kind: kind ?? "",
			kindCode: kindCode ?? "",
			category: category ?? "",
			rule: rule ?? "",
			severity: severity ?? "",
			confidence: confidence ?? "",
			cellKind,
			cellSeverity,
			cellA,
			cellB,
			cellConfidence,
			open: () => openPairOf(rowLocator),
		};
	};

	const rows = async (): Promise<readonly RobotFindingRow[]> => {
		const locators = await model.findAll(ids.rowFinding);
		const out: RobotFindingRow[] = [];
		for (const locator of locators) out.push(await readRow(locator));

		return out;
	};

	const pairPanel = () => model.find(ids.pairPanel);

	const readPair = async (): Promise<RobotPair> => {
		const panel = pairPanel();
		const [findingId, kind, severity] = await Promise.all([
			panel.getAttribute(attrs.findingId),
			panel.getAttribute(attrs.kind),
			panel.getAttribute(attrs.severity),
		]);
		const connectionLocators = await panel.locator(testIdSelector(ids.pairConnection)).all();
		const connections: RobotConnection[] = [];
		for (const connection of connectionLocators) {
			if (!(await connection.isVisible())) continue;
			const [a, b, text] = await Promise.all([
				connection.getAttribute(attrs.a),
				connection.getAttribute(attrs.b),
				connection.innerText(),
			]);
			connections.push({ a: a ?? "", b: b ?? "", text: trimmed(text) });
		}
		const optionLocators = await panel.locator(testIdSelector(ids.memberOption)).all();
		const memberCount = optionLocators.length;
		const detailTerms = await panel.locator(`${testIdSelector(ids.pairDetails)} dt`).all();
		const detailValues = await panel.locator(`${testIdSelector(ids.pairDetails)} dd`).all();
		const details: Record<string, string> = {};
		for (let index = 0; index < detailTerms.length; index += 1) {
			const label = trimmed(await detailTerms[index].innerText());
			const value = detailValues[index] === undefined ? "" : trimmed(await detailValues[index].innerText());
			if (label !== "") details[label] = value;
		}
		const locA = panel.locator(testIdSelector(ids.pairLocA));
		const locB = panel.locator(testIdSelector(ids.pairLocB));
		const cli = await panel.locator(testIdSelector(ids.pairCli)).innerText();
		const labelLocators = await panel.locator(testIdSelector(ids.memberLabel)).all();
		const label = labelLocators[0] === undefined ? "" : await labelLocators[0].innerText();

		return {
			findingId: findingId ?? "",
			kind: kind ?? "",
			severity: severity ?? "",
			title: trimmed(await panel.locator(testIdSelector(ids.pairTitle)).innerText()),
			locA: trimmed(await locA.innerText()),
			locB: trimmed(await locB.innerText()),
			placeA: (await locA.getAttribute(attrs.place)) ?? "",
			placeB: (await locB.getAttribute(attrs.place)) ?? "",
			connections,
			cli: cli.trim(),
			highlighted: await highlighted(),
			memberCount,
			memberLabel: label.trim(),
			details,
		};
	};

	const highlighted = async (): Promise<number> => {
		const locators = await model.findAll(ids.pairHighlight);
		let count = 0;
		for (const locator of locators) {
			if (await locator.isVisible()) count += 1;
		}

		return count;
	};

	return {
		open: async (htmlPath) => {
			await model.open(htmlPath);
		},
		tabs: async () => {
			const out: string[] = [];
			for (const tab of vocabulary.tabs) {
				const found = await model.findAll(ids.tab(tab.key));
				if (found.length > 0) out.push(tab.key);
			}

			return out;
		},
		activeTab: async () => {
			for (const tab of vocabulary.tabs) {
				const found = await model.findAll(ids.tab(tab.key));
				const first = found[0];
				if (first === undefined) continue;
				if ((await first.getAttribute("aria-selected")) === "true") return tab.key;
			}

			return null;
		},
		openTab: async (key) => {
			await model.click(ids.tab(key));
			await model.waitFor(ids.panel(key), "visible");
		},
		counters: async () => {
			const out: Record<string, number> = {};
			for (const key of vocabulary.counters) {
				const found = await model.findAll(ids.counter(key));
				const first = found[0];
				if (first === undefined) continue;
				out[key] = NUMBER_OF(await first.getAttribute(attrs.value));
			}

			return out;
		},
		folders: async () => {
			const locators = await model.findAll(ids.folderNode);
			const out: RobotFolder[] = [];
			for (const locator of locators) {
				const [path, count] = await Promise.all([
					locator.getAttribute(attrs.path),
					locator.getAttribute(attrs.count),
				]);
				out.push({ path: path ?? "", count: NUMBER_OF(count) });
			}

			return out;
		},
		findings: {
			rows,
			row: async (a, b) => {
				for (const row of await rows()) {
					if (row.a === a && row.b === b) return row;
				}

				return null;
			},
		},
		groups: {
			members: async () => {
				const switcher = model.find(ids.memberSwitcher);
				const locators = await switcher.locator(testIdSelector(ids.memberOption)).all();
				const out: RobotMember[] = [];
				for (const locator of locators) {
					out.push({
						id: (await locator.getAttribute(attrs.member)) ?? "",
						text: trimmed(await locator.innerText()),
					});
				}

				return out;
			},
		},
		pair: {
			open: async (a, b) => {
				const row = await rows().then((all) => all.find((item) => item.a === a && item.b === b));
				if (row === undefined) throw new Error(`no finding row with a=${a} b=${b}`);
				await row.open();
			},
			read: readPair,
			highlighted,
			next: async () => {
				await model.click(ids.memberNext);
			},
			prev: async () => {
				await model.click(ids.memberPrev);
			},
		},
		screenshot: async (name) => {
			await model.screenshot(name);
		},
		close: async () => {
			await model.close();
		},
	};
};
