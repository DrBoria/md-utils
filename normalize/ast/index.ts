// packages/utils/normalize/ast/index.ts (export of the canonical TypeScript IR)
export { kindCloseness } from "./kind-closeness";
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
	DeclaredNameIr,
	DeclaredNameKind,
	WrittenIr,
} from "./ts-canonical-ir";

export { tsFunctionToCanonicalIr, tsModuleRelations } from "./ts-canonical-ir";

export type {
	CanonicalMethodParam,
	CanonicalPropertyMember,
	CanonicalMethodMember,
	CanonicalEntityMember,
	CanonicalEntityShape,
} from "./entity";
export { entityToCanonicalShape } from "./entity";

export type { Layer1Kind } from "../types";
export type { NamedDeclaration } from "./ts-layers";
export { layer1KindOf, namedDeclarationsOf, parseTsSource, primitiveValueOf, tsParser } from "./ts-layers";
