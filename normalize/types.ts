// packages/utils/normalize/types.ts (100% stateless, 0 dependencies on ESLint/DB)

/**
 * Where one element of a normal form lives in the source (§2.5, §5.0): the
 * coordinates of what the matcher compares — the written element from its start
 * to its end (a whole opening tag, a declaration, a declared name, a literal),
 * not a point. Both ends, 0-based, the end exclusive (like TypeScript's own
 * positions).
 *
 * Every codec fills the same fields: the function IR (`IrOrigin`), the entity
 * shape, the CSS declaration, the markup node. A matcher copies the span into
 * the observation's `Place` as-is (`placeOf` in `@md-code/utils/evidence/scoring`)
 * and the report paints it — nothing looks the span up in the line.
 * `column`/`lineEnd`/`columnEnd` are omitted only when the codec has no position
 * (a synthesized member, a line the source does not write).
 */
export interface OriginSpan {
  readonly line: number;
  readonly column?: number;
  readonly lineEnd?: number;
  readonly columnEnd?: number;
}

/** One position as the parser reports it: 0-based line and character. */
export interface OriginPosition {
  readonly line: number;
  readonly column: number;
}

export interface NormalizeResult<TCanonical, TMeta = Record<string, unknown>> {
  readonly canonical: TCanonical;
  readonly diagnostics: readonly string[];
  readonly meta: TMeta; // original tokens/dialect (e.g. Tailwind classes for denormalization)
}

export interface BidirectionalNormalizer<TSource, TCanonical, TOptions = void> {
  readonly dialect: string;
  normalize(input: TSource, options?: TOptions): NormalizeResult<TCanonical>;
  denormalize(canonical: TCanonical, options?: TOptions): TSource;
}

// --- relations: part of the normal form (§4.3 "Relations") -----------------------------------
//
// A relation is what one piece does to another. It belongs to the normal form: every codec
// returns the relations of the piece it normalizes, next to its canonical form. No product
// prefix and no namespace — a relation is the same for every product, so
// the language's relation names are the vocabulary, not a product's list (§1.3: no lists in
// code). The codec emits the names as strings taken from the syntax it read; the storage
// layer maps a name to its number.

/**
 * One relation of one piece to another piece (§4.3). `kind` is a name from the language's
 * vocabulary (the eight relations of the §4.3 table), `subkind` a refinement that also
 * comes from the syntax — `null` when the source does not refine it. `target` is written
 * exactly as the source wrote it; resolving it to a file, a package or a global is the
 * job of the path canonicalizer of the plugin (§1.3), not of the codec.
 *
 * Only a relation to ANOTHER piece is a relation: local reads and assignments inside one
 * body stay in that body's canonical form (§2.6 "Only a relation to another piece becomes
 * an edge"). `from` is the acting piece's local key.
 */
export interface Relation {
  /** The acting piece's local key. */
  readonly from: string;
  /** The relation name — a name from the language's vocabulary (§4.3 table). */
  readonly kind: string;
  /** The refinement of the relation, also a name from syntax; `null` when there is none. */
  readonly subkind: string | null;
  /** The target as the source wrote it. */
  readonly target: string;
  /** The 0-based line of the relation in its source file. */
  readonly line: number;
}

/**
 * The result of normalizing ONE piece: its canonical form and its relations. The two come
 * from the same codec call (§2.3, step 2: "the codec counts the form of each piece AND its
 * relations") — there is no second pass over the source for the relations.
 */
export interface PieceResult<TCanonical> {
  readonly canonical: TCanonical;
  readonly relations: readonly Relation[];
}

/**
 * The layer-1 descriptor every piece carries: the original tree as written, using the
 * parser's own kind names. `is` is never translated; it is the parser's string.
 *
 * `own` is always the declaration node — `VariableDeclaration` for every `const/let/var`
 * piece, the declaration itself otherwise. `initializer` is what stands on the right of a
 * variable declaration (§2.6 "kind.own is the declaration, kind.initializer is what it
 * is"): the parser's own name of the initializer node itself (for a tagged template the
 * template node, not its tag) and the name the source gave the factory — the callee
 * (`defineTheme`, `t.model`) or the tag text (`styled.section`). It is `null` when the
 * declaration has no initializer.
 *
 * `ancestors` is nearest first, at most 8 levels. `descendants` is flat, without
 * `SyntaxList` and punctuation tokens; JSDoc is added explicitly (for an arrow the
 * doc comment sits on the enclosing VariableStatement).
 */
export interface Layer1Kind {
  readonly own: { readonly is: string; readonly name: string | null; readonly line: number };
  readonly initializer: {
    readonly is: string;
    readonly origin: string | null;
  } | null;
  readonly parent: { readonly is: string } | null;
  readonly ancestors: readonly { readonly is: string }[];
  readonly descendants: readonly { readonly is: string; readonly depth: number }[];
}

/**
 * The layer-2 canonical form of a `value` piece (§2.6): what the initializer writes —
 * the parser's own kind name of the initializer node, the initializer text as written,
 * and the primitive value when the initializer is a primitive literal. The codec invents
 * no normal form for it: the YAML asks `kind.initializer.*`.
 */
export interface CanonicalValuePiece {
  readonly initializerKind: string;
  readonly text: string;
  readonly value?: string | number | boolean | null;
}
