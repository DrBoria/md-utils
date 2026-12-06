// THE WORKER SIDE OF ONE JOB. A tool's worker module ends with
// `workerEntry((data, beat) => build(data, beat))`; this function reads the
// channel the parent sent, runs the job and reports exactly once.
//
// The order is the protocol: post the message, store the done state, notify. The
// port is closed in the same tick after the notify — the terminal message was
// already queued on the parent's end, and `receiveMessageOnPort` still finds it.
// A synchronous throw and a rejected promise are the same answer: one `error`
// message and the error flag. Invalid `workerData` is reported the same way when
// a port exists, so a mis-wired caller sees its job fail instead of hang.

import { MessagePort, isMainThread, workerData } from "node:worker_threads";

import { DONE_ERROR, DONE_OK, TICK_CELL, errorText, notifyDone } from "./channel";
import type { SignalMessage } from "./channel";
import type { Json } from "./types";
import { reportFailure } from "../errors/index";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** A posted return value may be a promise; the entry follows it instead of ending. */
const isThenable = (value: unknown): value is PromiseLike<unknown> =>
	isRecord(value) && typeof value["then"] === "function";

/** The port every report goes to, or null when the caller handed none. */
const portOf = (raw: unknown): MessagePort | null =>
	isRecord(raw) && raw["port"] instanceof MessagePort ? raw["port"] : null;

/** The shared flag, or null when the caller handed no buffer. */
const sabOf = (raw: unknown): SharedArrayBuffer | null =>
	isRecord(raw) && raw["sab"] instanceof SharedArrayBuffer ? raw["sab"] : null;

/** The job's data. `undefined` means the caller forgot it — not the same as `null`. */
const dataOf = (raw: unknown): { ok: true; data: Json } | { ok: false } =>
	isRecord(raw) && "data" in raw ? { ok: true, data: raw["data"] as Json } : { ok: false };

/**
 * The body of a worker module: read the input, run `fn`, report once, close the
 * port. `beat` posts progress and bumps the tick; it never raises the done flag,
 * so a waiting parent is woken only by the terminal message.
 *
 * THE ONE FAILURE HANDLER of a tool's build lives here: a failed job prints its
 * sentence to stderr the moment it fails — while the lint is still walking files,
 * not when ESLint finally formats its report — and an error thrown outside `fn`
 * goes through the same line. `label` is the tool's name for that line.
 */
export function workerEntry<R>(fn: (data: Json, beat: (done: number, total: number, stage: string) => void) => R, label = "md-code"): void {
	const say = (error: unknown): void => {
		reportFailure(`${label}: ${errorText(error)}`);
	};
	process.once("uncaughtException", say);
	process.once("unhandledRejection", say);
	const raw: unknown = workerData;
	const port = portOf(raw);
	if (port === null) {
		process.stderr.write("chain: workerData.port is not a MessagePort\n");

		return;
	}
	const sab = sabOf(raw);
	if (sab === null) {
		port.postMessage({ type: "error", message: "chain: workerData.sab is not a SharedArrayBuffer" } satisfies SignalMessage);
		port.close();

		return;
	}
	const input = dataOf(raw);
	if (!input.ok) {
		port.postMessage({ type: "error", message: "chain: workerData.data is missing" } satisfies SignalMessage);
		port.close();

		return;
	}

	const flag = new Int32Array(sab);
	let settled = false;
	const send = (message: SignalMessage, state: number): void => {
		// Post first, then store, then notify: the parent drains after it wakes.
		port.postMessage(message);
		notifyDone(sab, state);
	};
	const fail = (error: unknown): void => {
		if (settled) return;
		settled = true;
		say(error);
		send({ type: "error", message: errorText(error) }, DONE_ERROR);
		port.close();
	};
	const succeed = (result: unknown): void => {
		if (settled) return;
		settled = true;
		send({ type: "done", result }, DONE_OK);
		port.close();
	};
	const beat = (done: number, total: number, stage: string): void => {
		if (settled) return;
		Atomics.add(flag, TICK_CELL, 1);
		port.postMessage({ type: "progress", stage, done, total } satisfies SignalMessage);
	};

	try {
		const result = fn(input.data, beat);
		if (isThenable(result)) {
			result.then(succeed, fail);

			return;
		}
		succeed(result);
	} catch (error) {
		fail(error);
	}
}

/** Whether this code runs inside a worker thread — a builder here would nest. */
export function inWorkerThread(): boolean {
	return !isMainThread;
}
