// packages/utils/csr/edge-walk.ts — the shared edge-walk over `EdgeCsrView`.
//
// Products read the SAME edges (§4.3: no namespace, one edge per piece). Each
// filter walks them itself (a `same-import` filter by `call`/`framework`, an
// `inheritance` filter by `declare`, a `shared-usages` filter by `import`). The
// walk is a typed-array scan — no database, no parser — so it lives here once,
// and the filters stay pure (only `EdgeCsrView` in, verdicts out).
//
// A node of `EdgeCsrView` is a FILE id (§2.1: nodes are the unique file ids of
// `src_file_id`/`dst_file_id`). A filter holds RECORD ids, so it needs the file of
// each record to find its node — the caller passes `recordFileIds` (the map the
// product builds from `SagaStreamContext`). An edge whose target is outside the
// repository has `dst_file_id = null`, so it joins no node (`dstNodeIds[i] = 0`)
// but stays in the forward walk by `labelIds` → `labelTable` (`global#<name>` or
// `node_modules/<pkg>/<sub>`, §1.3).

import type { EdgeCsrView } from "./edge-csr";

/** One edge of the forward walk of a node, decoded. */
export interface ForwardEdge {
        /** The node this edge points to (the target's file); `0` when the target is outside the repository. */
        readonly dstNodeId: number;
        /** The relation kind code (1..8), decoded from `edgeMeta[8..15]`. */
        readonly edgeKind: number;
        /** The relation subkind code (0 when the source does not refine it), decoded from `edgeMeta[0..7]`. */
        readonly subkind: number;
        /** The packed flags word, or `null` when the edge carries no flags. */
        readonly flags: number | null;
        /** The interned target symbol (`labelTable[labelIds[i]]`). */
        readonly target: string;
}

/**
 * Every edge whose SOURCE node is `srcNodeId`, decoded.
 *
 * The walk is `fwdOffsets[srcNodeId]..fwdOffsets[srcNodeId + 1]` — the CSR slice.
 * Returns empty when the node is beyond the view's range.
 */
export function edgesFrom(
        view: EdgeCsrView,
        srcNodeId: number,
): readonly ForwardEdge[] {
        const start = view.fwdOffsets[srcNodeId];
        const end = view.fwdOffsets[srcNodeId + 1];
        const out: ForwardEdge[] = [];
        for (let i = start; i < end; i++) {
                const meta = view.edgeMeta[i];
                const subkind = meta & 0xff;
                const edgeKind = (meta >> 8) & 0xff;
                const flagsWord = (meta >> 16) & 0xffff;
                out.push({
                        dstNodeId: view.dstNodeIds[i],
                        edgeKind,
                        subkind,
                        flags: flagsWord === 0 ? null : flagsWord,
                        target: view.labelTable[view.labelIds[i]] ?? "",
                });
        }
        return out;
}

/**
 * Every edge whose TARGET node is `srcNodeId` (the reverse walk — «who imports»).
 *
 * The reverse walk is `revOffsets[srcNodeId]..revOffsets[srcNodeId + 1]`; an edge
 * whose target is outside the repository joins no reverse slot (§2.1). Returns
 * the source node of each importing edge.
 */
export function edgesInto(
        view: EdgeCsrView,
        dstNodeId: number,
): readonly number[] {
        const start = view.revOffsets[dstNodeId];
        const end = view.revOffsets[dstNodeId + 1];
        const out: number[] = [];
        for (let i = start; i < end; i++) {
                out.push(view.revSrcIds[i]);
        }
        return out;
}

/**
 * The record ids of `recordFileIds` whose FILE node is `fileId`, for the common
 * «both records are on the same file / same subtree» checks. Ascending.
 */
export function recordsOnNode(
        recordFileIds: ReadonlyMap<number, number>,
        fileId: number,
): number[] {
        const out: number[] = [];
        // The build target has no `downlevelIteration`, so iterate via the entry array.
        const entries = Array.from(recordFileIds.entries());
        for (const entry of entries) {
                if (entry[1] === fileId) out.push(entry[0]);
        }
        out.sort((a, b) => a - b);
        return out;
}

/**
 * Does the pair share a COMMON TARGET of the given relation kinds?
 * (a `same-import` filter: both components `call`/`framework` to the SAME
 * `<Badge />`; a `shared-usages` filter: both `import` the same subtree.)
 *
 * `matchEdge` refines the kind/subkind the caller needs; when omitted, any edge
 * of one of `kinds` counts. `recordFileIds` maps each record to its file node;
 * an edge whose target is outside the repository (`dstNodeId = 0`) is matched by
 * the `target` string only (global / package targets, §1.3).
 */
export function sharesTarget(
        view: EdgeCsrView,
        recordFileIds: ReadonlyMap<number, number>,
        recordA: number,
        recordB: number,
        kinds: readonly number[],
        matchEdge?: (edge: ForwardEdge) => boolean,
): boolean {
        const fileIdA = recordFileIds.get(recordA);
        const fileIdB = recordFileIds.get(recordB);
        if (fileIdA === undefined || fileIdB === undefined) return false;
        const edgesA = edgesFrom(view, fileIdA);
        const edgesB = edgesFrom(view, fileIdB);
        for (const edgeA of edgesA) {
                if (!kinds.includes(edgeA.edgeKind)) continue;
                if (matchEdge !== undefined && !matchEdge(edgeA)) continue;
                for (const edgeB of edgesB) {
                        if (!kinds.includes(edgeB.edgeKind)) continue;
                        if (matchEdge !== undefined && !matchEdge(edgeB)) continue;
                        if (edgeA.target === edgeB.target) return true;
                }
        }
        return false;
}