// THE CHAIN. One job per chain: the first `run()` starts it, every later `run()`
// hands back the same answer, and `rerun()` is the only way to start it again.
// This is what makes the second rule invocation cheap: it never waits,
// because the first one already produced (or is producing) the one answer.
//
// The state is a field of the created object, never a module global, so two
// callers in one process cannot see each other's jobs. `then` is the "what runs
// once it is ready" step: eager in sync mode, a promise in async mode.

import { runAsync } from "./adapter";
import type { Chain, ChainOptions, ChainState, Json, Outcome, RunOptions, Step } from "./types";

export function createChain<M>(options: ChainOptions<M>): Chain<M> {
	let current: ChainState = "idle";
	let answer: Outcome<M> | Promise<Outcome<M>> | null = null;

	// Recompute the data before every start: a rerun sees the options as they are
	// now, not as they were when the chain was created.
	const dataOf = (): Json => (typeof options.job.data === "function" ? options.job.data() : options.job.data);
	const remember = (outcome: Outcome<M>): Outcome<M> => {
		current = outcome.state === "ready" ? "ready" : "failed";

		return outcome;
	};
	const start = (): Outcome<M> | Promise<Outcome<M>> => {
		current = "running";
		const run: RunOptions = { workerUrl: options.job.workerUrl, data: dataOf() };
		if (options.onProgress !== undefined) run.onProgress = options.onProgress;
		if (options.mode === "sync") return remember(options.adapter.wait<M>(run));

		return runAsync<M>(options.adapter, run).then(remember);
	};
	const run = (): Outcome<M> | Promise<Outcome<M>> => {
		if (answer === null) answer = start();

		return answer;
	};
	const rerun = (): Outcome<M> | Promise<Outcome<M>> => {
		answer = start();

		return answer;
	};
	const then = <T>(next: (outcome: Outcome<M>) => T): Step<T> => {
		const first = run();

		return first instanceof Promise ? first.then(next) : next(first);
	};

	return { run, rerun, then, state: () => current };
}
