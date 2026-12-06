import { describe, expect, it } from "vitest";

import { isWithin } from "@md-code/utils/fs";

// One pure string question: is a path the root itself, a child of it, or a
// sibling whose name merely starts the same? A caller with more than one root
// asks the same question of every one.

describe("isWithin", () => {
	it("accepts the root itself", () => {
		expect(isWithin("/repo", ["/repo"])).toBe(true);
	});

	it("accepts a child of the root", () => {
		expect(isWithin("/repo/src/a.ts", ["/repo"])).toBe(true);
	});

	it("refuses a sibling whose name starts with the root's", () => {
		expect(isWithin("/repo-other/a.ts", ["/repo"])).toBe(false);
	});

	it("refuses a path that leaves the root", () => {
		expect(isWithin("/elsewhere/a.ts", ["/repo"])).toBe(false);
	});

	it("accepts a path under any of the named roots", () => {
		expect(isWithin("/shared/ui/x.ts", ["/repo", "/shared/ui"])).toBe(true);
	});

	it("tolerates a trailing separator on a root", () => {
		expect(isWithin("/repo/src/a.ts", ["/repo/"])).toBe(true);
		expect(isWithin("/repo", ["/repo/"])).toBe(true);
	});
});
