// packages/utils/normalize/span.ts (stateless, 0 dependencies on ESLint/DB)
//
// The ONE way a codec says WHERE a written element lives: the span of the piece
// the matcher compares — both ends, 0-based, the end exclusive (like
// TypeScript's own positions). The same shape every codec fills (`OriginSpan`):
// the function IR, the entity shape, the CSS declaration, the markup node (the
// whole opening tag). A matcher copies it into the observation's `Place` as-is
// (`placeOf`) and the report paints it; nothing searches the line for it.

import type { OriginPosition, OriginSpan } from "./types";

/** The line/character view of a parser's source file (TypeScript's shape). */
export interface PositionSource {
  getLineAndCharacterOfPosition(position: number): { readonly line: number; readonly character: number };
}

/** A parser node: its own start and end offsets (`getStart()` skips leading trivia). */
export interface PositionedNode {
  getStart(): number;
  getEnd(): number;
}

/** The span between two positions: start and end, 0-based, end exclusive. */
export const spanBetween = (start: OriginPosition, end: OriginPosition): OriginSpan => ({
	line: start.line,
	column: start.column,
	lineEnd: end.line,
	columnEnd: end.column,
});

/**
 * The position of the character at `index` inside `text`, counted from the place
 * the text begins in its file (`base` — 0-based line and column of `text[0]`).
 */
const positionInText = (text: string, index: number, base: OriginPosition): OriginPosition => {
	let line = base.line;
	let lineStart = 0;
	for (let i = 0; i < index && i < text.length; i += 1) {
		if (text[i] === "\n") {
			line += 1;
			lineStart = i + 1;
		}
	}

	return { line, column: (line === base.line ? base.column : 0) + (index - lineStart) };
};

/**
 * The span of a substring `[start, end)` of `text`, counted from the place the
 * text begins in its file (`base`). For the text scanners (Vue/Angular templates,
 * styled templates) that read a slice of the source without a parser.
 */
export const spanOfText = (
	text: string,
	start: number,
	end: number,
	base: OriginPosition = { line: 0, column: 0 },
): OriginSpan => {
	const from = Math.max(0, Math.min(start, text.length));
	const to = Math.max(from, Math.min(end, text.length));

	return spanBetween(positionInText(text, from, base), positionInText(text, to, base));
};

/** The span of a substring of `text` that starts at `start` from `base`, shifted by `lineOffset` lines. */
export const spanOfTextAt = (
	text: string,
	start: number,
	end: number,
	base: OriginPosition,
	lineOffset: number,
): OriginSpan => {
	const span = spanOfText(text, start, end, base);

	return lineOffset === 0
		? span
		: { ...span, line: span.line + lineOffset, lineEnd: (span.lineEnd ?? span.line) + lineOffset };
};
/**
 * The span of a parser node (a TypeScript AST node, its `tagName`, its `name`):
 * both ends of the node as the parser reports them, 0-based, the end exclusive.
 */
export const spanOfNode = (sourceFile: PositionSource, node: PositionedNode): OriginSpan => {
  const start = sourceFile.getLineAndCharacterOfPosition(node.getStart());
  const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd());

  return spanBetween(
    { line: start.line, column: start.character },
    { line: end.line, column: end.character },
  );
};

/** Shift a span by whole lines (a source slice read from another line of its file). */
export const spanShiftLines = (span: OriginSpan, lineOffset: number): OriginSpan =>
  lineOffset === 0
    ? span
    : { ...span, line: span.line + lineOffset, lineEnd: (span.lineEnd ?? span.line) + lineOffset };
