// packages/utils/normalize/css/index.ts — the CSS codecs (styled, Tailwind, SCSS).
export { styledTemplateToCssDecls } from "./styled-css";
export { colorCloseness, numericCloseness, shadowCloseness } from "./value-closeness";
export { tailwindToCssDecls, tailwindTokensOfTree } from "./tailwind-css";
export type { MarkupNodeLike, MarkupTreeLike } from "./tailwind-css";
export { scssToCssDecls } from "./scss-css";
export { canonicalizeCssValue, canonicalizeDeclaration, splitTopLevelDeclarations } from "./canonical-css";
export type { CanonicalCssDecl, CanonicalCssValue, CssSourceDialect, CssValueKind } from "./canonical-css";