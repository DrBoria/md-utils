// packages/utils/csr/edge-csr.ts

import { TextDecoder, TextEncoder } from "node:util";

import { layoutSections, pieceOf } from "./layout";

export interface EdgeCsrView {
	readonly nodeCount: number;
	readonly edgeCount: number;
	readonly fwdOffsets: Uint32Array; // [nodeCount + 1]
	readonly dstNodeIds: Uint32Array; // [edgeCount]
	readonly edgeMeta: Uint32Array; // [edgeCount]: bits[0..7]=subkind, bits[8..15]=edgeKind, bits[16..31]=flags
	readonly labelIds: Uint32Array; // [edgeCount]: index into the interned symbol-names table
	readonly revOffsets: Uint32Array; // [nodeCount + 1]
	readonly revSrcIds: Uint32Array; // [edgeCount]
	readonly revEdgeIdx: Uint32Array; // [edgeCount]: O(1) reference into edgeMeta/labelIds
	readonly labelTable: readonly string[];
}

export interface EdgeCsrParts {
	readonly fwdOffsets: Uint32Array;
	readonly dstNodeIds: Uint32Array;
	readonly edgeMeta: Uint32Array;
	readonly labelIds: Uint32Array;
	readonly revOffsets: Uint32Array;
	readonly revSrcIds: Uint32Array;
	readonly revEdgeIdx: Uint32Array;
	readonly labelTable: readonly string[];
}

/**
 * Build an `EdgeCsrView` from its typed-array parts and the label table.
 *
 * The parts are placed into the view as-is; no copying occurs. The caller must ensure
 * that all typed arrays are views over the same `ArrayBuffer` for zero-copy access.
 */
export function buildEdgeCsrView(parts: EdgeCsrParts): EdgeCsrView {
	return {
		nodeCount: parts.fwdOffsets.length - 1,
		edgeCount: parts.dstNodeIds.length,
		fwdOffsets: parts.fwdOffsets,
		dstNodeIds: parts.dstNodeIds,
		edgeMeta: parts.edgeMeta,
		labelIds: parts.labelIds,
		revOffsets: parts.revOffsets,
		revSrcIds: parts.revSrcIds,
		revEdgeIdx: parts.revEdgeIdx,
		labelTable: parts.labelTable,
	};
}

/**
 * Split an `EdgeCsrView` back into its typed-array parts and label table.
 *
 * This is the inverse of `buildEdgeCsrView`; each part is the original typed array.
 */
export function decomposeEdgeCsrView(view: EdgeCsrView): EdgeCsrParts {
	return {
		fwdOffsets: view.fwdOffsets,
		dstNodeIds: view.dstNodeIds,
		edgeMeta: view.edgeMeta,
		labelIds: view.labelIds,
		revOffsets: view.revOffsets,
		revSrcIds: view.revSrcIds,
		revEdgeIdx: view.revEdgeIdx,
		labelTable: view.labelTable,
	};
}

/**
 * Binary layout of an `EdgeCsrView` for snapshot or IPC:
 *
 *   nodeCount:  uint32
 *   edgeCount:  uint32
 *   fwdOffsets: (nodeCount + 1) * 4 bytes (Uint32Array)
 *   dstNodeIds: edgeCount * 4 bytes (Uint32Array)
 *   edgeMeta:   edgeCount * 4 bytes (Uint32Array)
 *   labelIds:   edgeCount * 4 bytes (Uint32Array)
 *   revOffsets: (nodeCount + 1) * 4 bytes (Uint32Array)
 *   revSrcIds:  edgeCount * 4 bytes (Uint32Array)
 *   revEdgeIdx: edgeCount * 4 bytes (Uint32Array)
 *   labelTable: variable — see below
 *
 * The `labelTable` is an interned array of strings. Its binary form is:
 *   labelCount:      uint32
 *   For each label:
 *     byteLength:    uint32
 *     bytes:         byteLength bytes (UTF-8 encoding of the string)
 *
 * Total size for the typed arrays: 8 + 4*(N+1) + 4*E + 4*E + 4*E + 4*(N+1) + 4*E + 4*E,
 * where N = nodeCount, E = edgeCount.
 *
 * This matches the document's description: all numeric arrays are plain typed arrays
 * stored inline after the two counts, in little-endian order.
 */
export function serializeEdgeCsrView(view: EdgeCsrView): Uint8Array {
	const HEADER_BYTES = 8;
	const encoder = new TextEncoder();
	const header = new DataView(new ArrayBuffer(HEADER_BYTES));
	header.setUint32(0, view.nodeCount, true);
	header.setUint32(4, view.edgeCount, true);

	const plans = [
		{ alignment: 4, byteLength: view.fwdOffsets.byteLength },
		{ alignment: 4, byteLength: view.dstNodeIds.byteLength },
		{ alignment: 4, byteLength: view.edgeMeta.byteLength },
		{ alignment: 4, byteLength: view.labelIds.byteLength },
		{ alignment: 4, byteLength: view.revOffsets.byteLength },
		{ alignment: 4, byteLength: view.revSrcIds.byteLength },
		{ alignment: 4, byteLength: view.revEdgeIdx.byteLength },
	];

	let labelTableBytes = 4;
	for (const label of view.labelTable) labelTableBytes += 4 + encoder.encode(label).length;

	const { starts, total } = layoutSections(HEADER_BYTES, plans);
	const out = new Uint8Array(total + labelTableBytes);
	out.set(new Uint8Array(header.buffer), 0);

	const sections = [view.fwdOffsets, view.dstNodeIds, view.edgeMeta, view.labelIds, view.revOffsets, view.revSrcIds, view.revEdgeIdx];
	for (let i = 0; i < sections.length; i++) out.set(new Uint8Array(sections[i].buffer, sections[i].byteOffset, sections[i].byteLength), starts[i]);

	let o = starts[6] + plans[6].byteLength;
	const countView = new DataView(out.buffer, out.byteOffset + o, 4);
	countView.setUint32(0, view.labelTable.length, true);
	o += 4;
	for (const label of view.labelTable) {
		const bytes = encoder.encode(label);
		const lengthView = new DataView(out.buffer, out.byteOffset + o, 4);
		lengthView.setUint32(0, bytes.length, true);
		o += 4;
		out.set(bytes, o);
		o += bytes.length;
	}

	return out;
}

/**
 * Rebuild an `EdgeCsrView` from the serialized bytes produced by `serializeEdgeCsrView`.
 *
 * The typed arrays land on the buffer the caller handed in: without a copy while every section
 * offset is a multiple of its element width — always true for bytes written by
 * `serializeEdgeCsrView` — and with a copy of that one section otherwise. The copy exists
 * because a caller may pass a subarray of any buffer, and a TypedArray refuses a start offset
 * that is not a multiple of its width.
 */
export function deserializeEdgeCsrView(bytes: Uint8Array): EdgeCsrView {
	const HEADER_BYTES = 8;
	if (bytes.byteLength < HEADER_BYTES) {
		throw new Error("EdgeCSR deserialize: input too short for header");
	}
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const nodeCount = dv.getUint32(0, true);
	const edgeCount = dv.getUint32(4, true);

	// Seven typed sections of 4 bytes; labelTable — the variable part at the end.
	const plans = [
		{ alignment: 4, byteLength: (nodeCount + 1) * 4 }, // fwdOffsets
		{ alignment: 4, byteLength: edgeCount * 4 }, // dstNodeIds
		{ alignment: 4, byteLength: edgeCount * 4 }, // edgeMeta
		{ alignment: 4, byteLength: edgeCount * 4 }, // labelIds
		{ alignment: 4, byteLength: (nodeCount + 1) * 4 }, // revOffsets
		{ alignment: 4, byteLength: edgeCount * 4 }, // revSrcIds
		{ alignment: 4, byteLength: edgeCount * 4 }, // revEdgeIdx
	];
	const { starts } = layoutSections(HEADER_BYTES, plans);

	const read = (index: number, count: number): Uint32Array => {
		const plan = plans[index];
		const piece = pieceOf(bytes, starts[index], plan.byteLength, plan.alignment);
		return new Uint32Array(piece.arrayBuffer, piece.byteOffset, count);
	};
	const fwdOffsets = read(0, nodeCount + 1);
	const dstNodeIds = read(1, edgeCount);
	const edgeMeta = read(2, edgeCount);
	const labelIds = read(3, edgeCount);
	const revOffsets = read(4, nodeCount + 1);
	const revSrcIds = read(5, edgeCount);
	const revEdgeIdx = read(6, edgeCount);

	// labelTable: 4 bytes for the counter, then for each label 4 bytes of length + its bytes.
	const typedSectionsEnd = starts[6] + plans[6].byteLength;
	if (typedSectionsEnd + 4 > bytes.byteLength) throw new Error("EdgeCSR deserialize: input too short for labelTable count");
	const labelCount = dv.getUint32(typedSectionsEnd, true);
	let o = typedSectionsEnd + 4;

	const decoder = new TextDecoder();
	const labelTable: string[] = [];
	for (let i = 0; i < labelCount; i++) {
		if (o + 4 > bytes.byteLength) throw new Error("EdgeCSR deserialize: input too short for label byte length");
		const byteLen = dv.getUint32(o, true);
		o += 4;
		if (o + byteLen > bytes.byteLength) throw new Error("EdgeCSR deserialize: input too short for label bytes");
		labelTable.push(decoder.decode(bytes.subarray(o, o + byteLen)));
		o += byteLen;
	}

	return { nodeCount, edgeCount, fwdOffsets, dstNodeIds, edgeMeta, labelIds, revOffsets, revSrcIds, revEdgeIdx, labelTable };
}