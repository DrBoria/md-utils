// WHAT A PROCESS HAS TO SPEND: the heap it was given, how much of that it has used,
// and the arithmetic that answers whether it is close to the limit. Nothing here
// prints, nothing here decides what to do about it — the caller owns both.

import { getHeapStatistics } from "node:v8";

import { DEFAULTS } from "./config/defaults";

/** The two numbers every question here is about, in MB. */
type HeapNumbers = { usedMb: number; limitMb: number };

/** What a watchdog answers: the steps crossed since the last call, and the gate. */
type MemoryWatch = {
	/** Budget steps crossed since the previous call, the largest first. */
	note(): number[];
	/** Whether the last of `steps` has been reached. */
	over(): boolean;
};

/** The heap Node was started with, in MB — `--max-old-space-size` decides it. */
const heapLimitMb = (): number => Math.round(getHeapStatistics().heap_size_limit / DEFAULTS.bytesPerMb);

/** How much of it this process has spent right now, in MB. */
const heapUsedMb = (): number => Math.round(process.memoryUsage().heapUsed / DEFAULTS.bytesPerMb);

/**
 * The budget a run measures itself against: the caller's own number when it has one
 * (`memoryBudget` in a config), the heap Node was given otherwise. A budget that is
 * zero, negative or not a number is no budget at all — the heap's own number answers
 * instead, which is the only one the process really has.
 */
const heapBudget = (optionMb?: number | null): number => {
	const option = optionMb ?? 0;

	return Number.isFinite(option) && option > 0 ? Math.round(option) : heapLimitMb();
};

/** How much of the budget is spent, 0..1. A budget that is no number spends nothing. */
const usedFraction = (numbers: HeapNumbers): number => (numbers.limitMb > 0 ? numbers.usedMb / numbers.limitMb : 0);

/**
 * Whether a run is close enough to its budget to settle what it holds and carry on
 * with less. Strictly above the factor: at exactly 80 % nothing is flushed.
 */
const nearLimit = (numbers: HeapNumbers, factor: number): boolean => usedFraction(numbers) > factor;

/**
 * A watchdog over the heap: `note` measures the budget now and answers the steps
 * crossed since the previous call (the largest first), `over` whether the last of
 * them has been reached. It prints nothing and knows no phase — the caller owns
 * the sentence a crossing is reported in. `steps` are the caller's fractions of
 * the budget (0.5, 0.8, …); a step already reported is not reported twice.
 */
const memoryWatch = (budgetMb: number, steps: readonly number[]): MemoryWatch => {
	const budget = heapBudget(budgetMb);
	const said = new Set<number>();
	const fraction = (): number => usedFraction({ usedMb: heapUsedMb(), limitMb: budget });

	return {
		note(): number[] {
			const now = fraction();
			const fresh = steps.filter((step) => !said.has(step) && now >= step).sort((left, right) => right - left);
			for (const step of fresh) said.add(step);

			return fresh;
		},
		over(): boolean {
			const last = steps[steps.length - 1];

			return last !== undefined && fraction() >= last;
		},
	};
};

export { heapBudget, heapLimitMb, heapUsedMb, memoryWatch, nearLimit, usedFraction };
export type { HeapNumbers, MemoryWatch };
