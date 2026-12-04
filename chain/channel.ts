// THE WIRE: one shared flag, one port, and the order that makes the pair safe.
//
// The worker posts its message FIRST, then stores the done state, then notifies.
// A parent that wakes up therefore always finds the message waiting in the port.
// `notifyDone` is also the worker's own last word on failure: an entry that throws
// raises the error state itself, which is how a dead job is reported without any
// silence watchdog. Only a process killed from outside cannot raise it.
//
// NOTHING HERE IS NODE-ONLY: `MessageChannel`, `SharedArrayBuffer` and `Atomics`
// are the platform APIs a browser worker uses too. Only the blocking wait and the
// worker launch need `node:worker_threads` (see `./node-runtime`).

import type { Progress } from "./types";

/** The done cell: 1 = finished with a result, 2 = finished with an error. */
export const DONE_OK = 1;
export const DONE_ERROR = 2;
/** The progress cell, incremented by every beat. */
export const TICK_CELL = 1;

// [0] the done state, [1] the tick — the layout `createChannel` allocates.
const DONE_CELL = 0;
const CELLS = 2;

/** What the worker posts: progress while it works, then exactly one terminal word. */
export type SignalMessage =
	| ({ type: "progress" } & Progress)
	| { type: "done"; result: unknown }
	| { type: "error"; message: string };

/** What a parent collected once the worker raised the flag. */
export type Signal = { done: number; messages: SignalMessage[] };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Whatever was thrown, as the one line a report keeps: the message, no stack. */
export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** A posted object, narrowed field by field — never trusted. */
export function asMessage(value: unknown): SignalMessage | null {
	if (!isRecord(value)) return null;
	const type = value["type"];
	if (type === "done") return { type: "done", result: value["result"] };
	if (type === "error") return { type: "error", message: String(value["message"]) };
	if (type === "progress") {
		return {
			type: "progress",
			stage: String(value["stage"]),
			done: Number(value["done"]),
			total: Number(value["total"]),
		};
	}

	return null;
}

/** Raise the done state and wake the one thread waiting on it. */
export function notifyDone(sab: SharedArrayBuffer, state: number): void {
	const flag = new Int32Array(sab);
	Atomics.store(flag, DONE_CELL, state);
	Atomics.notify(flag, DONE_CELL);
}

/** One channel: a shared buffer with the done state and the tick, and two ports. */
export function createChannel(): { sab: SharedArrayBuffer; port: MessagePort; peer: MessagePort } {
	const { port1, port2 } = new MessageChannel();

	return {
		sab: new SharedArrayBuffer(CELLS * Int32Array.BYTES_PER_ELEMENT),
		port: port1,
		peer: port2,
	};
}
