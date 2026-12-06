// THE ONE FAILURE HANDLER of this workspace.
//
// Every tool here (a uniqueness rule, the architecture rule, the chain that
// carries a build's answer) ends in this module: a config error, a dead builder,
// a crash outside the job. A failure is announced ONCE, on stderr, in the words
// the caller hands over — no module prints its own copy, and the same sentence is
// never printed twice in one process.
//
// Nothing here knows about any tool: the sentence (and any prefix) is built by
// the caller; the handler only decides that the line is written in the moment the
// failure happens — not when ESLint formats its report after the last file.

const announced = new Set<string>();

/** The sentence a failure is announced in: an Error's own message, anything else stringified. */
const failureText = (error: unknown): string => (error instanceof Error ? error.message : String(error ?? ""));

/** Announce a failure once. Returns the sentence so the caller can reuse it. */
const reportFailure = (error: unknown): string => {
	const text = failureText(error).trim();
	if (!text || announced.has(text)) return text;
	announced.add(text);
	process.stderr.write(`${text}\n`);

	return text;
};

/** One run, one slate: forget what was already announced. */
const resetFailures = (): void => announced.clear();

let installed = false;

/**
 * Install the process-level handlers — ONCE per process. Every rule calls this
 * when its plugin module loads, so a failure that escapes a rule (not only a
 * config error the rule catches) is announced by the same one line, and the
 * process ends non-zero instead of dying with an unhandled stack.
 */
const installFailureHandler = (): void => {
	if (installed) return;
	installed = true;
	process.on("uncaughtException", (error: unknown) => {
		reportFailure(error);
		process.exitCode = 1;
	});
	process.on("unhandledRejection", (reason: unknown) => {
		reportFailure(reason);
		process.exitCode = 1;
	});
};

export { failureText, installFailureHandler, reportFailure, resetFailures };

