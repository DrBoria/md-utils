// THE RUNTIME SEAM. A chain does not own a worker type: it owns a job and asks an
// adapter to start it. The adapter is the only place that knows how a thread is
// spawned and, in sync mode, how the caller blocks for the answer. This module
// stays runtime-free — `./node-runtime` is the Node implementation.

import { asMessage, errorText } from "./channel";
import type { Outcome, RunOptions } from "./types";

/** What starting a job hands back: the one way to stop listening. */
export type ChainRun = { stop(): void };

/**
 * One runtime's way to run a job. `start` is the async door: launch the worker,
 * report every posted value and every crash, and return a stop handle. `wait` is
 * the sync door: run the job and block until it answers.
 */
export type ChainAdapter = {
	start(options: RunOptions, onMessage: (message: unknown) => void, onError: (error: unknown) => void): ChainRun;
	wait<R>(options: RunOptions): Outcome<R>;
};

/**
 * Start a job through `adapter` and resolve with its outcome. Never rejects: a
 * failed start, a reported error and a non-zero exit are all answers a rule can
 * print.
 */
export function runAsync<R>(adapter: ChainAdapter, options: RunOptions): Promise<Outcome<R>> {
	return new Promise<Outcome<R>>((resolve) => {
		let settled = false;
		let run: ChainRun | null = null;
		const finish = (outcome: Outcome<R>): void => {
			if (settled) return;
			settled = true;
			run?.stop();
			resolve(outcome);
		};
		const onMessage = (raw: unknown): void => {
			const message = asMessage(raw);
			if (message === null) return;
			if (message.type === "progress") {
				options.onProgress?.({ stage: message.stage, done: message.done, total: message.total });

				return;
			}
			if (message.type === "done") {
				finish({ state: "ready", result: message.result as R });

				return;
			}
			finish({ state: "failed", message: message.message });
		};
		run = adapter.start(options, onMessage, (error) => finish({ state: "failed", message: errorText(error) }));
		// A synchronous start failure settles before `run` exists; stop it if it did.
		if (settled) run.stop();
	});
}
