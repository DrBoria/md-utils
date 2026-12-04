// Default imports, not `import * as`: the namespace object of a builtin is
// frozen, so a caller that patches `fs.writeSync` (a test that counts writes
// single-record writes) would never see it. `fs` here IS `module.exports`.
import fs from "node:fs";
import path from "node:path";

import { encodeJson } from "./encode";

// NODE-ONLY streaming JSON writer. A workspace-wide document is far beyond V8's
// maximum string length, so the whole document can never be built by one
// JSON.stringify call (that throws `RangeError: Invalid string length`). The
// envelope is written compactly, record by record, so no single string is larger
// than one record while the file stays a valid JSON document with the same
// shape: `{"key":value,…,"array":[record,record],…}\n`.
const writeJson = (outPath: string, data: Record<string, unknown>): void => {
	const entries = Object.entries(data);
	// JSON.stringify returns `undefined` (not a string) for `undefined`, a function
	// and a symbol. Handing that to fs.writeSync throws with the file already open
	// and truncated, so every value is checked BEFORE anything is created on disk:
	// a bad document leaves the previous file exactly as it was.
	for (const [key, value] of entries) {
		if (Array.isArray(value)) {
			for (const item of value) encodeJson(item, `${JSON.stringify(key)}[]`);
		} else {
			encodeJson(value, JSON.stringify(key));
		}
	}
	fs.mkdirSync(path.dirname(outPath), { recursive: true });
	// `<file>.tmp` + fsync + rename: a reader never sees a half-written document,
	// and a crash leaves either the old file or the new one, never a prefix.
	const tmp = `${outPath}.tmp`;
	const fd = fs.openSync(tmp, "w");
	let written = false;
	try {
		fs.writeSync(fd, "{");
		entries.forEach(([key, value], index) => {
			fs.writeSync(fd, `${index === 0 ? "" : ","}${JSON.stringify(key)}:`);
			if (!Array.isArray(value)) {
				fs.writeSync(fd, encodeJson(value, JSON.stringify(key)));

				return;
			}
			fs.writeSync(fd, "[");
			value.forEach((item, itemIndex) => {
				fs.writeSync(fd, `${itemIndex === 0 ? "" : ","}${encodeJson(item, JSON.stringify(key))}`);
			});
			fs.writeSync(fd, "]");
		});
		fs.writeSync(fd, "}\n");
		fs.fsyncSync(fd);
		written = true;
	} finally {
		fs.closeSync(fd);
		if (!written) fs.rmSync(tmp, { force: true });
	}
	fs.renameSync(tmp, outPath);
};

export { writeJson };
