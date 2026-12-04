// NODE-ONLY. Write a whole file so a reader never observes a partial one.
import { randomUUID } from "node:crypto";
import fs from "node:fs";

// Write a whole file so a reader never sees half of it: the bytes go to a sibling
// temp name and are renamed into place, and the rename is atomic on the same
// filesystem. The pid and a random UUID keep two writers in one process from
// colliding without module-level state; the temp file is removed when the rename
// fails so a failed write leaves no litter beside the index.
const writeFileAtomic = (file: string, text: string): void => {
	const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
	try {
		fs.writeFileSync(tmp, text);
		fs.renameSync(tmp, file);
	} catch (error) {
		try {
			fs.rmSync(tmp, { force: true });
		} catch {
			// The temp file may not have been created; the write error is the real one.
		}
		throw error;
	}
};

export { writeFileAtomic };
