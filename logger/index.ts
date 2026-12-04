// The single entry of `@md-code/utils/logger`: the stage log's stream and the one
// line it writes per stage. `./state` owns the stream, `./log-line` spells one entry.
export { disable, enable, enabled, flush, stage, write } from "./state";
export { logLine } from "./log-line";
export type { LogEntry } from "./log-line";
