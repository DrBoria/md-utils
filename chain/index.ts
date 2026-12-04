// The pure entry of `@md-code/utils/chain`: the mechanic a tool uses to run a
// build thread without any clock. Nothing here imports a Node builtin — the
// runtime that spawns the thread is the `./node` subpath.
export { createChain } from "./chain";
export { DONE_ERROR, DONE_OK, TICK_CELL, asMessage, createChannel, errorText, notifyDone } from "./channel";
export type { Signal, SignalMessage } from "./channel";
export { runAsync } from "./adapter";
export type { ChainAdapter, ChainRun } from "./adapter";
export type { Chain, ChainMode, ChainOptions, ChainState, Job, Json, Outcome, Progress, RunOptions, Step } from "./types";
