// packages/utils/normalize/index.ts (export of the normalizers)
export type {
  NormalizeResult,
  BidirectionalNormalizer,
  Relation,
  PieceResult,
  Layer1Kind,
  CanonicalValuePiece,
  OriginSpan,
  OriginPosition,
} from "./types";
export { spanBetween, spanOfText, spanOfTextAt, spanOfNode, spanShiftLines } from "./span";
export { pathGlobMatches } from "./glob-match";
export type {
  CssValueKind,
  CssSourceDialect,
  CanonicalCssValue,
  CanonicalCssDecl,
} from "./css/canonical-css";
export {
  canonicalizeCssValue,
  canonicalizeDeclaration,
  splitTopLevelDeclarations,
} from "./css/canonical-css";
export { tailwindToCssDecls, tailwindTokensOfTree } from "./css/tailwind-css";
export { styledTemplateToCssDecls } from "./css/styled-css";
export { scssToCssDecls } from "./css/scss-css";
export { colorCloseness, numericCloseness, shadowCloseness } from "./css/value-closeness";
export type {
  CanonicalHtmlAttr,
  CanonicalHtmlNode,
  CanonicalHtmlTree,
  ReactHtmlOptions,
  ReactHtmlLimits,
  ComponentSource,
} from "./markup/react-html";
export { reactHtmlToCanonicalTree } from "./markup/react-html";
export { tagCloseness } from "./markup/tag-closeness";
export { vueHtmlToCanonicalTree } from "./markup/vue-html";
export { angularHtmlToCanonicalTree } from "./markup/angular-html";
export type {
  CanonicalFunctionIR,
  IrFamily,
  IrSubkind,
  IrOrigin,
  Ident,
  Literal,
  Bin,
  Unary,
  Update,
  Select,
  Call,
  ArrayLit,
  ObjectMemberIr,
  ObjectLit,
  ElementAccess,
  Template,
  Spread,
  IrExpression,
  VarDecl,
  Assign,
  Return,
  CaseIr,
  Branch,
  Loop,
  Seq,
  ExpressionStatement,
  BreakIr,
  ContinueIr,
  ThrowIr,
  IrStatement,
  IrNode,
  ParameterIr,
  SignatureIr,
  CallIr,
  ReturnIr,
  AssignIr,
  BranchIr,
  WrittenIr,
} from "./ast/ts-canonical-ir";
export { tsFunctionToCanonicalIr, tsModuleRelations } from "./ast/ts-canonical-ir";
export { kindCloseness } from "./ast/kind-closeness";
export type { NamedDeclaration } from "./ast/ts-layers";
export { layer1KindOf, namedDeclarationsOf, parseTsSource, primitiveValueOf, tsParser } from "./ast/ts-layers";
export type {
  CanonicalMethodParam,
  CanonicalPropertyMember,
  CanonicalMethodMember,
  CanonicalEntityMember,
  CanonicalEntityShape,
} from "./ast/entity";
export { entityToCanonicalShape } from "./ast/entity";
