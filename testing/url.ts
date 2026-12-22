// THE ADDRESS OF THE PAGE, parsed with the standard `URL` class. Every answer is
// read from `page.url()` at call time: nothing is cached, so a navigation the
// test just triggered is already visible here.

import type { Page } from "playwright";

/** One address the page is showing, parsed into the parts a test asks about. */
export interface UrlModel {
	/** The full address the page is showing. */
	href(): string;
	/** The path part of the address. */
	path(): string;
	/** The hash part of the address, without the leading `#`. */
	hash(): string;
	/** One query parameter, or `null` when the address does not carry it. */
	param(name: string): string | null;
	/** Every query parameter of the address. */
	params(): Record<string, string>;
}

/** A model over the address of one Playwright page. */
export const createUrlModel = (page: Page): UrlModel => {
	// Parsed on every call: `page.url()` changes as the test moves.
	const current = (): URL => new URL(page.url());

	return {
		href: () => current().href,
		path: () => current().pathname,
		hash: () => current().hash.slice(1),
		param: (name) => current().searchParams.get(name),
		params: () => Object.fromEntries(current().searchParams),
	};
};
