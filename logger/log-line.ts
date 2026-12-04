// The pure half of the stage log: one entry, spelled as one line. A staged
// pipeline writes a JSON line per stage so a wrong value can be replayed step by
// step instead of guessed from the final report; how that line looks is the only
// thing that does not need a file, so it lives here and the stream lives in
// `./state`.

/** One line of the log: when it happened, which stage, and whatever the stage says. */
export type LogEntry = { ts: number; stage: string } & Record<string, unknown>;

/** The line as it is written: one JSON object and a newline. */
const logLine = (entry: LogEntry | Record<string, unknown>): string => `${JSON.stringify(entry)}\n`;

export { logLine };
