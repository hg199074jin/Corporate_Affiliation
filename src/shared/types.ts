export type PersonnelRoleCategory = "法定代表人" | "财务负责人" | "主要人员";

export interface PersonnelChangeRecord {
  date: string;
  item: string;
  role: PersonnelRoleCategory;
  before: string;
  after: string;
  joined: string[];
  left: string[];
}

export interface ChangeRecord {
  date: string;
  item: string;
  before: string;
  after: string;
}

export interface CompanyCapture {
  id: string;
  companyName: string;
  shortName: string;
  status: string | null;
  statusAttention: StatusAttention | null;
  establishmentDate: string | null;
  legalRepresentative: string | null;
  address: string | null;
  phones: string[];
  email: string | null;
  emails: string[];
  shareholders: string[];
  personnelChanges: PersonnelChangeRecord[];
  changeRecords: ChangeRecord[];
  executives: Array<{ name: string; role: string | null }>;
  sourceUrl: string;
  capturedAt: number;
  missingFields: string[];
  warnings: string[];
}

export type StatusAttentionKind = "cancellation" | "revocation" | "abnormal" | "moveOut" | "other";

export interface StatusAttention {
  kind: StatusAttentionKind;
  date: string | null;
  label: string;
  rawText: string;
}

export type RiskLevel = "none" | "low" | "medium" | "high";

export type EvidenceStrength = "strong" | "suspicious" | "statusAttention";

export type EvidenceKind =
  | "legalRepresentative"
  | "exactPhone"
  | "exactEmail"
  | "samePersonName"
  | "phoneTail"
  | "emailDomain"
  | "addressSimilarity"
  | "statusAttention"
  | "historicalOverlap"
  | "historicalOverlapPossible";

export interface EvidenceItem {
  id: string;
  kind: EvidenceKind;
  strength: EvidenceStrength;
  riskLevel: RiskLevel;
  companyIds: string[];
  companyNames: string[];
  fieldLabel: string;
  matchedValue: string;
  originalValues: string[];
  normalizedValues: string[];
  description: string;
  details?: string;
}

export interface ComparisonResult {
  id: string;
  comparedAt: number;
  companies: CompanyCapture[];
  companyIds: string[];
  riskLevel: RiskLevel;
  conclusion: string;
  summary: string;
  evidence: EvidenceItem[];
  warnings: string[];
}

export interface HistoryRecord {
  id: string;
  title: string;
  shortNames: string[];
  companyNames: string[];
  createdAt: number;
  updatedAt: number;
  result: ComparisonResult;
}

export interface MessageSuccess<TType extends string, TData> {
  type: TType;
  ok: true;
  data: TData;
}

export interface MessageError<TType extends string> {
  type: TType;
  ok: false;
  error: string;
}

export type MessageResponse<TType extends string, TData> =
  | MessageSuccess<TType, TData>
  | MessageError<TType>;

export interface CaptureCurrentPageRequest {
  type: "capture.currentPage.request";
}

export type CaptureCurrentPageResult = MessageResponse<"capture.currentPage.result", CompanyCapture>;

export interface CaptureUpdateRequest {
  type: "capture.update";
  capture: CompanyCapture;
}

export type CaptureUpdateResult = MessageResponse<"capture.update.result", { captures: CompanyCapture[] }>;

export interface CapturesListMessage {
  type: "captures.list";
}

export type CapturesListResult = MessageResponse<"captures.list.result", SidePanelState>;

export interface CapturesClearMessage {
  type: "captures.clear";
}

export type CapturesClearResult = MessageResponse<"captures.clear.result", { captures: CompanyCapture[] }>;

export interface ComparisonGenerateMessage {
  type: "comparison.generate";
}

export type ComparisonGenerateResult = MessageResponse<
  "comparison.generate.result",
  { result: ComparisonResult; record: HistoryRecord }
>;

export interface HistoryListMessage {
  type: "history.list";
}

export type HistoryListResult = MessageResponse<"history.list.result", { records: HistoryRecord[] }>;

export interface HistoryGetMessage {
  type: "history.get";
  recordId: string;
}

export type HistoryGetResult = MessageResponse<"history.get.result", { record: HistoryRecord | null }>;

export interface SidePanelState {
  captures: CompanyCapture[];
  latestResult: ComparisonResult | null;
  history: HistoryRecord[];
}

export interface DetailOpenMessage {
  type: "detail.open";
  recordId: string;
}

export type DetailOpenResult = MessageResponse<"detail.open.result", { url: string }>;

export interface ExportExcelMessage {
  type: "export.excel";
  recordId: string;
}

export type ExportExcelResult = MessageResponse<"export.excel.result", { filename: string; dataUrl: string }>;

export type ExtensionMessage =
  | CaptureCurrentPageRequest
  | CaptureCurrentPageResult
  | CaptureUpdateRequest
  | CaptureUpdateResult
  | CapturesListMessage
  | CapturesListResult
  | CapturesClearMessage
  | CapturesClearResult
  | ComparisonGenerateMessage
  | ComparisonGenerateResult
  | HistoryListMessage
  | HistoryListResult
  | HistoryGetMessage
  | HistoryGetResult
  | DetailOpenMessage
  | DetailOpenResult
  | ExportExcelMessage
  | ExportExcelResult;

export type ExtensionRequest =
  | CaptureCurrentPageRequest
  | CaptureUpdateRequest
  | CapturesListMessage
  | CapturesClearMessage
  | ComparisonGenerateMessage
  | HistoryListMessage
  | HistoryGetMessage
  | DetailOpenMessage
  | ExportExcelMessage;

export type ExtensionResult =
  | CaptureCurrentPageResult
  | CaptureUpdateResult
  | CapturesListResult
  | CapturesClearResult
  | ComparisonGenerateResult
  | HistoryListResult
  | HistoryGetResult
  | DetailOpenResult
  | ExportExcelResult;
