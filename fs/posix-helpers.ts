// packages/utils/fs/posix-helpers.ts
// Pure helpers shared by the plugin's path canonicalizer (§1.3):
// - toPosixPath: normalise a path to POSIX separators
// - stripTrailingSlash: drop one or more trailing '/'
// - matchAliasPrefix: longest-matching alias prefix for a specifier

const toPosixPath = (abs: string): string => {
  return abs.replace(/\\/g, "/");
};

const stripTrailingSlash = (value: string): string => {
  return value.replace(/\/+$/, "");
};

// One import alias as the §1.3 canonicalizer stores it: the prefix it maps
// from, the canonical key its target holds, and whether the prefix is a
// wildcard (`@md-code/*`). `target` and `isWildcard` are the extra fields the
// `{prefix; …}` shape admits.
type AliasMatcher = {
  readonly prefix: string;
  readonly target: string;
  readonly isWildcard: boolean;
};

// The resolved canonical target for `specifier`, or null when no alias matches.
// Matching is on the segment boundary: the specifier is the prefix itself, or
// starts with `prefix + "/"`. The longest prefix wins (a `@md-code/styles/themes`
// alias beats a `@md-code` one). A wildcard alias appends the specifier's tail
// to its target; a file alias resolves to its own target. The trailing `/` on a
// wildcard prefix is tolerated, so both the `@md-code/x` and the `@md-code/x/`
// spelling of a prefix match the same way.
const matchAliasPrefix = (
  specifier: string,
  aliases: readonly AliasMatcher[],
): string | null => {
  const clean = specifier.replace(/\\/g, "/");
  let matched: AliasMatcher | null = null;
  let matchedLen = -1;

  for (const alias of aliases) {
    const prefix = alias.prefix.replace(/\/+$/, "");
    if (prefix.length === 0) continue;
    if (prefix.length <= matchedLen) continue;
    if (clean === prefix || clean.startsWith(`${prefix}/`)) {
      matched = alias;
      matchedLen = prefix.length;
    }
  }

  if (matched === null) return null;
  if (matched.isWildcard) {
    const prefix = matched.prefix.replace(/\/+$/, "");
    return `${matched.target}/${clean.slice(prefix.length + 1)}`;
  }
  return matched.target;
};

export { matchAliasPrefix, stripTrailingSlash, toPosixPath };
export type { AliasMatcher };