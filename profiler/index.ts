// The single entry of `@md-code/utils/profiler`: the stopwatch that reads the
// clock and the heap (`./profiler`), the table it prints (`./table`), and the
// shapes both report (`./types`).
export { createProfiler } from "./profiler";
export { renderTable } from "./table";
export type { Meter, PhaseRow, Profiler, ProfilerOptions, ProfilerTableOptions } from "./types";
