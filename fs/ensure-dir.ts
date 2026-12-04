// NODE-ONLY. Make a directory chain when it is not there yet.
import fs from "node:fs";

/** Make a directory and its parents if it is not there yet. */
const ensureDir = (dir: string): void => {
	fs.mkdirSync(dir, { recursive: true });
};

export { ensureDir };
