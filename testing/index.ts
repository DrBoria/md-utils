// THE SINGLE ENTRY of `@md-code/utils/tests`: the browser side of a test, as one
// object. Everything here is lodash for Playwright — no report, no product and
// no test id: every selector arrives from the caller.

import type { Page } from "playwright";

import { createHistoryModel } from "./history";
import type { HistoryModel } from "./history";
import { createPageModel } from "./page";
import type { PageModel, WaitState } from "./page";
import { createStorageModel } from "./storage";
import type { StorageArea, StorageModel } from "./storage";
import { createUrlModel } from "./url";
import type { UrlModel } from "./url";

export { createHistoryModel } from "./history";
export { createPageModel, testIdSelector } from "./page";
export { createReportRobot } from "./robot";
export { createStorageModel } from "./storage";
export { createUrlModel } from "./url";
export type { HistoryModel, PageModel, StorageArea, StorageModel, UrlModel, WaitState };
export type {
	ReportRobot,
	RobotAttrs,
	RobotConnection,
	RobotFindingRow,
	RobotFolder,
	RobotMember,
	RobotPair,
	RobotTestIds,
	RobotVocabulary,
} from "./robot";

/** One page, its address, its history and its storages, as a fixture script drives them. */
export interface BrowserModel {
	/** The page itself: find, click, hover, read, scroll, wait, screenshot. */
	page: PageModel;
	/** The address the page is showing. */
	url: UrlModel;
	/** The history of the page. */
	history: HistoryModel;
	/** `localStorage` and `sessionStorage` of the page. */
	storage: StorageModel;
}

/** A model over one Playwright page. `screenshotsDir` is where `page.screenshot` writes. */
export const createBrowserModel = (page: Page, options: { screenshotsDir: string }): BrowserModel => ({
	page: createPageModel(page, options),
	url: createUrlModel(page),
	history: createHistoryModel(page),
	storage: createStorageModel(page),
});
