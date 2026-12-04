// THE FRAME A LONG WALK DRAWS: the only sign of life a slow run gives. Whether it
// draws at all is the caller's decision; this module is the frame, not the policy.

/** One frame of a walk: what is happening, and how far it has got. */
type ProgressPoint = {
	stage: string;
	done: number;
	total: number;
};

/**
 * One finished line of a walk: `read / total <label> read`. The label is the
 * caller's word for what is counted (files, modules, rows) and has no default —
 * this module does not know what a caller walks. The newline is the caller's to
 * add or drop: a rewritten frame wants `\r`, a log wants `\n`.
 */
const progressLine = (read: number, total: number, label: string): string => `${read} / ${total} ${label} read`;

/**
 * A single line rewritten in place, or a sink that does nothing. The decision to
 * print at all is the caller's (`on`: a TTY, not an editor host, not disabled by
 * an env switch). `\r` and no newline: the terminal shows the last frame anyway,
 * and a redirected stream would otherwise collect one line per file.
 */
const progressTo = (stream: { write(text: string): unknown }, on: boolean): { line(point: ProgressPoint): void } => {
	if (!on) return { line: (): void => undefined };

	return {
		line({ stage, done, total }: ProgressPoint): void {
			stream.write(`\r${stage} · ${done} / ${total}`);
		},
	};
};

export { progressLine, progressTo };
export type { ProgressPoint };
