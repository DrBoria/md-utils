// THE HISTORY OF THE PAGE: the entries it holds and the moves between them. A
// navigation is asynchronous, so back and forward pause briefly before the test
// reads the page again, the same way a click does.

import type { Page } from "playwright";

/** How long to let a history move land, in milliseconds. */
const SETTLE_MS = 50;

/** The browser history of one page, as a fixture script drives it. */
export interface HistoryModel {
	/** Go one entry back and let the page settle. */
	back(): Promise<void>;
	/** Go one entry forward and let the page settle. */
	forward(): Promise<void>;
	/** Reload the page and wait for its `load` event. */
	reload(): Promise<void>;
	/** How many entries the history holds. */
	length(): Promise<number>;
	/** Add an entry for `path` without navigating. */
	push(path: string): Promise<void>;
	/** Replace the current entry with `path` without navigating. */
	replace(path: string): Promise<void>;
}

/** A model over the history of one Playwright page. */
export const createHistoryModel = (page: Page): HistoryModel => ({
	back: async () => {
		await page.goBack();
		await page.waitForTimeout(SETTLE_MS);
	},
	forward: async () => {
		await page.goForward();
		await page.waitForTimeout(SETTLE_MS);
	},
	reload: async () => {
		await page.reload({ waitUntil: "load" });
	},
	length: async () => page.evaluate(() => history.length),
	push: async (path) => {
		await page.evaluate((next: string) => history.pushState(null, "", next), path);
	},
	replace: async (path) => {
		await page.evaluate((next: string) => history.replaceState(null, "", next), path);
	},
});
