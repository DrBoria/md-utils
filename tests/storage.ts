// THE WEB STORAGES OF THE PAGE: what the report remembers across a reload. Both
// areas are read and written inside the page, through `page.evaluate`, so the
// caller gets the values the page itself would see.

import type { Page } from "playwright";

/** One web storage of the page, as a plain record the caller walks. */
export interface StorageArea {
	/** One key, or `null` when it is not set. */
	get(key: string): Promise<string | null>;
	/** Write one key. */
	set(key: string, value: string): Promise<void>;
	/** Forget one key. */
	remove(key: string): Promise<void>;
	/** Forget every key. */
	clear(): Promise<void>;
}

/** Both web storages of one page. */
export interface StorageModel {
	/** The `localStorage` of the page. */
	local: StorageArea;
	/** The `sessionStorage` of the page. */
	session: StorageArea;
}

/** The names of the two storages, as the page spells them. */
type StorageName = "localStorage" | "sessionStorage";

/** A model over both web storages of one Playwright page. */
export const createStorageModel = (page: Page): StorageModel => {
	// The name selects the storage inside the page; every method passes it along.
	const area = (name: StorageName): StorageArea => ({
		get: async (key) =>
			page.evaluate(
				([where, at]) => (window as unknown as Record<string, Storage>)[where].getItem(at),
				[name, key] as const,
			),
		set: async (key, value) => {
			await page.evaluate(
				([where, at, next]) => (window as unknown as Record<string, Storage>)[where].setItem(at, next),
				[name, key, value] as const,
			);
		},
		remove: async (key) => {
			await page.evaluate(
				([where, at]) => (window as unknown as Record<string, Storage>)[where].removeItem(at),
				[name, key] as const,
			);
		},
		clear: async () => {
			await page.evaluate(
				([where]) => (window as unknown as Record<string, Storage>)[where].clear(),
				[name] as const,
			);
		},
	});

	return { local: area("localStorage"), session: area("sessionStorage") };
};
