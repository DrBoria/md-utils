// packages/utils/normalize/markup/index.ts — the markup codecs (React JSX, Vue, Angular).
export { reactHtmlToCanonicalTree } from "./react-html";
export { tagCloseness } from "./tag-closeness";
export { vueHtmlToCanonicalTree } from "./vue-html";
export { angularHtmlToCanonicalTree } from "./angular-html";
export type {
	CanonicalHtmlAttr,
	CanonicalHtmlNode,
	CanonicalHtmlTree,
	ReactHtmlOptions,
	ReactHtmlLimits,
	ComponentSource,
} from "./react-html";