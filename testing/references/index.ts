// ── THE PUBLIC SURFACE OF THE SHEET RUNNER ──────────────────────────────────
//
// One function runs a sheet through the real CLI, one turns a run into keys and
// one holds a run against what a sheet demands. The shapes are exported with
// them: a caller that writes a sheet against them needs no other import.

export { runReferenceSheet } from "./run";
export { diffSheet, sheetKeys } from "./sheet";
export {
	categoryOfReferenceSheet,
	listReferenceSheets,
	readSheetExpectation,
	readSheetRerun,
	ruleIdsOf,
	weightsOfCategory,
	writeReferenceConfig,
} from "./suite";
export type {
	RunReportFile,
	RunReportMessage,
	SheetDiff,
	SheetExpectation,
	SheetMember,
	SheetMessage,
	SheetRerun,
	SheetRun,
	SheetRunOptions,
} from "./types";
export type { RawExpectedFinding, RawExpectedMember, RawExpectedSheet, ReferenceConfigSpec, ReferenceSheet } from "./suite";
