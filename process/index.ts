// The single entry of `@md-code/utils/process`: what this process is (its entry
// and its environment flags) and how much of its heap is left. The pure decisions
// live in `./decide`, the binding to `process.argv`/`process.env` in `./runtime`,
// and the heap arithmetic in `./memory`.
export { isCliEntry, isFlagOn } from "./decide";
export { envFlag } from "./runtime";
export { heapBudget, heapLimitMb, heapUsedMb, memoryWatch, nearLimit, usedFraction } from "./memory";
export type { HeapNumbers, MemoryWatch } from "./memory";
