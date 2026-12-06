// THE NODE RUNTIME of the chain: the only place that spawns a `worker_threads`
// worker and the only place that blocks on the shared flag.
//
// `start` is the async door: the worker is ref'd, its messages arrive as events,
// and `exit` is a real signal. `runSync` is the sync door: the calling thread
// waits on the shared flag the worker raises — the documented Node pattern, safe
// here because the waiting thread has nothing else to do. Neither door has a
// clock: an answer arrives on the worker's own terminal notify.
//
// Progress cannot be printed while the sync thread is blocked, so it is replayed
// after the wake, in the order it was posted.

import { MessageChannel, Worker, receiveMessageOnPort } from "node:worker_threads";
import type { MessagePort } from "node:worker_threads";

import { DONE_ERROR, asMessage, errorText } from "./channel";
import type { Signal, SignalMessage } from "./channel";
import type { ChainAdapter, ChainRun } from "./adapter";
import type { Outcome, Progress, RunOptions } from "./types";
import { reportFailure } from "../errors/index";

// [0] the done state, [1] the tick — the same layout the worker expects.
const DONE_CELL = 0;
const CELLS = 2;

const createNodeChannel = (): { sab: SharedArrayBuffer; port: MessagePort; peer: MessagePort } => {
	const { port1, port2 } = new MessageChannel();

	return { sab: new SharedArrayBuffer(CELLS * Int32Array.BYTES_PER_ELEMENT), port: port1, peer: port2 };
};

const startWorker = (options: RunOptions, channel: { sab: SharedArrayBuffer; port: MessagePort; peer: MessagePort }): Worker =>
	new Worker(options.workerUrl, {
		workerData: { port: channel.peer, sab: channel.sab, data: options.data },
		transferList: [channel.peer],
	});

/** Block until the worker signals, then drain everything it queued. No timeout. */
const waitSignal = (sab: SharedArrayBuffer, port: MessagePort): Signal => {
	const flag = new Int32Array(sab);
	Atomics.wait(flag, DONE_CELL, 0);
	const messages: SignalMessage[] = [];
	for (;;) {
		const received = receiveMessageOnPort(port);
		if (received === undefined) break;
		const message = asMessage(received.message);
		if (message !== null) messages.push(message);
	}

	return { done: Atomics.load(flag, DONE_CELL), messages };
};

/** `signal` → what a caller sees, reading the terminal message the worker posted. */
const settle = <R>(signal: Signal, onProgress: ((progress: Progress) => void) | undefined): Outcome<R> => {
	let outcome: Outcome<R> | null = null;
	for (const message of signal.messages) {
		if (message.type === "progress") {
			onProgress?.({ stage: message.stage, done: message.done, total: message.total });
			continue;
		}
		if (message.type === "done") outcome = { state: "ready", result: message.result as R };
		if (message.type === "error") outcome = { state: "failed", message: message.message };
	}
	if (outcome !== null) return outcome;

	return signal.done === DONE_ERROR
		? { state: "failed", message: "builder failed without a reason" }
		: { state: "failed", message: "builder finished without a result" };
};

const start = (
	options: RunOptions,
	onMessage: (message: unknown) => void,
	onError: (error: unknown) => void,
): ChainRun => {
	const channel = createNodeChannel();
	let worker: Worker;
	try {
		worker = startWorker(options, channel);
	} catch (error) {
		channel.port.close();
		channel.peer.close();
		onError(new Error(`builder did not start: ${errorText(error)}`));

		return { stop: () => {} };
	}

	let closed = false;
	const stop = (): void => {
		if (closed) return;
		closed = true;
		channel.port.close();
	};
	channel.port.on("message", (raw: unknown) => {
		if (!closed) onMessage(raw);
	});
	worker.on("error", (error: Error) => {
		reportFailure(`index worker: ${errorText(error)}`);
		if (!closed) onError(error);
	});
	worker.on("exit", (code: number) => {
		if (!closed) onError(new Error(`builder exited with code ${code}`));
	});

	return { stop };
};

/**
 * Start a worker and block until it signals. Never throws: a failed start, a
 * reported error and a missing terminal message are all answers.
 */
const runSync = <R>(options: RunOptions): Outcome<R> => {
	const channel = createNodeChannel();
	let worker: Worker;
	try {
		worker = startWorker(options, channel);
	} catch (error) {
		channel.port.close();
		channel.peer.close();

		return { state: "failed", message: `builder did not start: ${errorText(error)}` };
	}

	// A CLI whose rule waits here must not be held open by the worker handle: the
	// answer arrives through the shared flag, not through the event loop.
	worker.unref();
	// This handler cannot run while the thread is blocked in `Atomics.wait`; it is
	// only a guard so an unhandled `error` event cannot crash the parent.
	worker.on("error", (error: Error) => reportFailure(`index worker: ${errorText(error)}`));

	try {
		const outcome = settle<R>(waitSignal(channel.sab, channel.port), options.onProgress);
		// THE PARENT SIDE OF THE SAME HANDLER: when ESLint drives a rule, the build's
		// answer would otherwise reach the console only in ESLint's own report, after
		// the last file of a thousand. The message is the builder's own — this module
		// knows nothing about the tool that started it.
		if (outcome.state === "failed") reportFailure(outcome.message);

		return outcome;
	} finally {
		channel.port.close();
		void worker.terminate();
	}
};

/** The Node adapter a chain is given: worker threads for both doors. */
const nodeAdapter: ChainAdapter = { start, wait: runSync };

export { nodeAdapter, runSync };
