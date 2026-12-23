# Changelog

All notable changes to `@md-code/utils` are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

_Nothing yet._

## [0.1.0] - 2026-12-23

### Changed

- Entity and function codecs are occurrence-aware: `entityToCanonicalShape` and
  `tsFunctionToCanonicalIr` accept `{ occurrence, lineStart }` so two same-named
  declarations in one file normalize to their own lines instead of the first match.
- Checker-synthesized and foreign (e.g. `RequestInit`) members no longer invent a
  source line: a member not written in the probe file carries no `line`/`origin`.

## [0.0.5] - 2026-12-22

### Changed

- Shared analyzer utilities and evidence scoring used by `@md-code/eslint-plugin`, `@md-code/entities-uniqueness`, `@md-code/utils-uniqueness`, `@md-code/follow-architecture` and `@md-code/component-uniqueness`.

## [0.0.4] - 2026-11-30

### Fixed

- `./node/index-cache` — a tool fingerprint no longer depends on how the root is spelled: the code and tsconfig hashes spell every file relative to the root (with `/`), folded to one case on Windows. The same index is now `ready` for a CLI started from `C:\\…` and a lint server started from `c:\\…` (before: `uniqueness index is not built or is out of date` on every file).

## [0.0.3] - 2026-11-29

### Fixed

- `./node/file-index` — the index rewrite kept the old file open across the
  rename that replaces it, which fails with `EPERM` on Windows
 (the read descriptor is closed before `renameSync`, on every write path).

### Changed

- The package's ESLint config takes the scan scope and the monorepo root from the repository config (`eslint.config.cjs` two levels up) — this package is a repository of its own.
## [0.0.2] - 2026-11-29

### Added

- `./math` (`clamp01`, `saturate`, `ratio`, `atLeast`), `./format` (`percent`,
  `shareLabel`), `./function` (`debounce`) — the primitives the removed
  policy-laden helpers were standing in for.
- `./evidence` now takes the decay of a repeated observation as a required
  argument; `./collection` gains typed `page` and `uniqueSorted`; `./text` gains
  `splitWords`, `titleCase` and `offsetAfterKey`.

### Changed

- The package is a catalogue of independent generic primitives: one folder per
  kind of work, one subpath per folder, no folder importing a neighbour, no
  threshold, weight, decay default or product word inside. The policy those
  helpers used to carry now lives in the consumers that own it.

### Removed

- `transformToReadableFormat`, `transformPathToReadableFormat` — route naming
  policy of one admin application; both moved to
  `apps/_template-keystone/admin/sections/common/utils/readable-label.ts`, built
  on `splitWords` / `titleCase`.
- `useIsMobile` and the `./hooks` subpath — the hook moved next to the component
  that uses it (`@md-code/components/molecules/Carousel/useIsMobile.ts`); the
  package has no React peer dependency.
- `uniqueSortedLines`, `pctLabel`, `MIN_CORRESPONDENCE`, the `./evidence/display`
  and `./evidence/accumulate` modules and the `DEFAULT_RUN_DECAY` default — the
  arithmetic stayed, the policy went to the consumers.

  (`rename '…file-index.jsonl.tmp' -> '…file-index.jsonl'`). The cached read
  descriptor is now closed before the rename, and a failed rewrite closes it too.

- Registry release of the 0.0.2 code.

## [0.0.1] - 2026-11-24

### Added

- Initial public release under the `@md-code` scope.
