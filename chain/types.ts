// THE VOCABULARY OF THE CHAIN. Plain data is the only thing that crosses a thread
// boundary; an outcome has three states and no clock — a chain waits for its own
// worker's signal, never for a deadline. The public surface below is what a tool
// holds: `run` (one job per process), `then` (what runs once it is ready),
// `rerun` (the index went stale, build again) and `state` (what the chain is up to).

import type { ChainAdapter } from "./adapter";

/** Plain data, the only thing that crosses a thread boundary. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/**
 * How a job ended. There is no `timeout`: a chain either produced an answer,
 * is still building in the background, or failed with one line of why.
 */
export type Outcome<R> = {
	state: "ready" | "building" | "failed";
	// Present when `state` is `ready`.
	result?: R;
	// Why it failed: one line, no stack.
	message?: string;
};

/** What a worker reports while it works: which stage, and how far. */
export type Progress = { stage: string; done: number; total: number };

/** The work a chain runs: a worker module, and the data it is handed on each start. */
export type Job = {
	workerUrl: string | URL;
	// A function recomputes the data before every run; a value is handed as is.
	data: Json | (() => Json);
};

/** What one run of a job needs; `onProgress` is called for every progress message. */
export type RunOptions = {
	workerUrl: string | URL;
	data: Json;
	onProgress?: (progress: Progress) => void;
};

/** `sync` blocks the calling thread until the worker signals; `async` does not. */
export type ChainMode = "sync" | "async";

// `_M` is the result type of the job the chain will run; the options object itself
// carries no value of it, so the parameter is intentionally unused here.
export type ChainOptions<_M> = {
	mode: ChainMode;
	// The runtime that starts the worker and, in sync mode, waits for it.
	adapter: ChainAdapter;
	job: Job;
	onProgress?: (progress: Progress) => void;
};

/** Where a chain is: it has not run, is running, or has its one answer. */
export type ChainState = "idle" | "running" | "ready" | "failed";

/** What `then` produces: a value now (sync) or a promise of one (async). */
export type Step<T> = T | Promise<T>;

/**
 * One job per process, expressed as a chain. `run()` starts the work on the first
 * call and hands back the same result on every call after it; `rerun()` is the
 * only way to start it again. The state lives in this object, never in a module.
 */
export type Chain<M> = {
	run(): Outcome<M> | Promise<Outcome<M>>;
	then<T>(next: (outcome: Outcome<M>) => T): Step<T>;
	rerun(): Outcome<M> | Promise<Outcome<M>>;
	state(): ChainState;
};
