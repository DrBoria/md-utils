// THE BROWSER SIDE OF A TEST: one generic model of any HTML page, driven the way
// a reader drives it. This file is lodash for Playwright — it knows no report, no
// product and no test id: every selector arrives from the caller. A page model
// that knows a report's vocabulary lives with that report's package.
//
// EVERY ANSWER COMES FROM THE DOCUMENT. The model neither re-implements a counter
// nor remembers what was clicked: it reads the attribute or the text the page
// wrote, so a test that compares the page with the CLI stays a real comparison.

import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { Locator, Page } from "playwright";

/** The states `waitFor` accepts, named the way Playwright names them. */
export type WaitState = "visible" | "hidden" | "attached";

/** How long to let a re-render land after an interaction, in milliseconds. */
const SETTLE_MS = 50;

/** One generic page, as a fixture script drives it. */
export interface PageModel {
	/** Load an HTML file from disk and wait for its `load` event. */
	open(htmlPath: string): Promise<void>;
	/** The first node carrying the test id, as a locator. */
	find(testId: string): Locator;
	/** Every node carrying the test id, as locators. */
	findAll(testId: string): Promise<Locator[]>;
	/** Click the node carrying the test id, then let the page settle. */
	click(testId: string): Promise<void>;
	/** Hover the node carrying the test id, then let the page settle. */
	hover(testId: string): Promise<void>;
	/** Read one attribute of the node carrying the test id. */
	attribute(testId: string, name: string): Promise<string | null>;
	/** The visible text of the node carrying the test id. */
	text(testId: string): Promise<string>;
	/** The address the page is showing. */
	url(): string;
	/** `localStorage` of the page, as a plain record. */
	storage(): Promise<Record<string, string>>;
	/** Bring the node carrying the test id into view. */
	scrollTo(testId: string): Promise<void>;
	/** Wait for the node carrying the test id to reach a state. */
	waitFor(testId: string, state?: WaitState): Promise<void>;
	/** Write a screenshot into the screenshots directory the caller named. */
	screenshot(name: string): Promise<void>;
	/** Close the page. */
	close(): Promise<void>;
}

/** The selector of one test id. Quoted so a key with `:` or `.` still matches. */
export const testIdSelector = (testId: string): string => `[data-testid="${testId}"]`;

/**
 * A model over one Playwright page. `screenshotsDir` is where `screenshot` writes;
 * it has no default — a caller that omits it gets an error from `screenshot`.
 */
export const createPageModel = (page: Page, options: { screenshotsDir: string }): PageModel => {
	// Read through the optional shape: a JavaScript caller can still forget the
	// required field, and `screenshot` must say so instead of writing to `cwd`.
	const screenshotsDir = (options as { screenshotsDir?: string } | undefined)?.screenshotsDir;
	const find = (testId: string): Locator => page.locator(testIdSelector(testId));

	// A click on a static file page re-renders; it does not navigate, so neither
	// `load` nor `networkidle` tells a caller that the DOM was replaced. Every
	// interaction therefore pauses briefly; the reads that follow use the
	// auto-waiting locator API on their own.
	const settle = async (): Promise<void> => {
		await page.waitForTimeout(SETTLE_MS);
	};

	return {
		open: async (htmlPath) => {
			await page.goto(`file://${resolve(htmlPath)}`, { waitUntil: "load" });
		},
		find,
		findAll: async (testId) => find(testId).all(),
		click: async (testId) => {
			await find(testId).click();
			await settle();
		},
		hover: async (testId) => {
			await find(testId).hover();
			await settle();
		},
		attribute: async (testId, name) => find(testId).getAttribute(name),
		text: async (testId) => (await find(testId).innerText()).trim(),
		url: () => page.url(),
		storage: async () =>
			page.evaluate((): Record<string, string> => {
				const values: Record<string, string> = {};
				for (let at = 0; at < localStorage.length; at += 1) {
					const key = localStorage.key(at);
					if (key !== null) values[key] = localStorage.getItem(key) ?? "";
				}

				return values;
			}),
		scrollTo: async (testId) => {
			await find(testId).scrollIntoViewIfNeeded();
		},
		waitFor: async (testId, state = "visible") => {
			await find(testId).waitFor({ state });
		},
		screenshot: async (name) => {
			if (screenshotsDir === undefined || screenshotsDir === "") {
				throw new Error("screenshot(): screenshotsDir is not set — pass it to createPageModel");
			}
			await mkdir(screenshotsDir, { recursive: true });
			await page.screenshot({ path: join(screenshotsDir, `${name}.png`) });
		},
		close: async () => {
			await page.close();
		},
	};
};
