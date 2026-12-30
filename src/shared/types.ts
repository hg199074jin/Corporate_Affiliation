import type { AuditProject } from "./projects";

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

export interface ShareholderChangeRecord {
  date: string;
  item: string;
  before: string;
  after: string;
  joined: string[];
  left: string[];
}

export type ShareholderEntityType = "natural" | "legal" | "unknown";

export interface ShareholderDetail {
  name: string;
  entityType: ShareholderEntityType;
  ratio: number | null;
  ratioText: string | null;
  subscribedAmount: string | null;
  subscribedDate: string | null;
  paidAmount: string | null;
  paidDate: string | null;
  benefitRatio: number | null;
  sourceSection: string;
}

export interface EquityInvestment {
  companyName: string;
  legalRepresentative: string | null;
  registeredCapital: string | null;
  establishmentDate: string | null;
  region: string | null;
  industry: string | null;
  directRatio: number | null;
  totalRatio: number | null;
  ratioText: string | null;
}

export interface BranchInfo {
  name: string;
  manager: string | null;
  establishmentDate: string | null;
  status: string | null;
}

export interface GroupAffiliation {
  groupName: string;
  parentName: string | null;
  controllerName: string | null;
  coreMembers: string | null;
  peripheralMembers: string | null;
  memberInfo: string | null;
}

export interface ActualControllerInfo {
  name: string;
  kind: string | null;
  benefitRatio: number | null;
  votingRatio: number | null;
  sourceSection: string;
}

export interface BeneficialOwnerInfo {
  name: string;
  benefitType: string | null;
  benefitRatio: number | null;
  roleType: string | null;
  identification: string | null;
  sourceSection: string;
}

export interface BeneficialShareholderInfo {
  name: string;
  shareholderType: string | null;
  benefitRatio: number | null;
  chainText: string | null;
  sourceSection: string;
}

export interface BiddingRecord {
  title: string;
  role: string | null;
  tenderer: string | null;
  announceType: string | null;
  region: string | null;
  date: string | null;
  content: string | null;
  announcementId?: string | null;
  detailUrl?: string | null;
  rawText?: string | null;
}

export interface AdministrativeLicense {
  certificateNo: string;
  name: string | null;
  content: string | null;
  authority: string | null;
  validFrom: string | null;
  validTo: string | null;
}

export interface CustomerRecord {
  customerName: string;
  status: string | null;
  cooperationCount: number | null;
  amount: string | null;
  date: string | null;
  source: string | null;
}

export interface RecruitmentRecord {
  position: string;
  publishDate: string | null;
  salary: string | null;
  experience: string | null;
  location: string | null;
  content: string | null;
  rawText?: string | null;
}

export interface QualificationCertificate {
  certificateNo: string;
  name: string | null;
  certificationType: string | null;
  authority: string | null;
  status: string | null;
  issueDate: string | null;
  validTo: string | null;
  content: string | null;
  rawText?: string | null;
}

export interface AnnualReportLink {
  year: number | null;
  publishDate: string | null;
  url: string;
}

export interface AddressRecord {
  address: string;
  kind: "registered" | "business" | "communication" | "historical";
  date: string | null;
  sourceSection: string;
  verificationStatus?: "verified" | "uncertain";
}

export type DataSource = "riskbird" | "cicpa";

export interface WebsiteRecord {
  website: string;
  domain: string;
  icpNumber: string | null;
  auditDate: string | null;
  rawText: string;
  sourceSection: string;
}

export interface IntellectualPropertyRecord {
  kind: "patent" | "trademark" | "copyright" | "ipPledge";
  name: string;
  identifier: string;
  category: string | null;
  status: string | null;
  date: string | null;
  detailUrl: string | null;
  rawText: string;
  sourceSection: string;
}

export interface JudicialRecord {
  category: string;
  caseNo: string | null;
  title: string | null;
  parties: string | null;
  court: string | null;
  date: string | null;
  detailUrl: string | null;
  rawText: string;
  sourceSection: string;
}

export interface GuaranteeRecord {
  kind: "guarantee" | "equityPledge" | "chattelMortgage";
  party: string | null;
  counterparty: string | null;
  subject: string | null;
  amount: string | null;
  startDate: string | null;
  endDate: string | null;
  status: string | null;
  rawText: string;
  sourceSection: string;
}

export interface FinancingRecord {
  financingParty: string | null;
  round: string | null;
  valuation: string | null;
  amount: string | null;
  eventDate: string | null;
  title: string;
  rawText: string;
  sourceSection: string;
}

export interface SourceConflict {
  field: string;
  label: string;
  leftSource: DataSource;
  leftValue: string;
  rightSource: DataSource;
  rightValue: string;
}

export interface PartnerInfo {
  name: string;
  role: string;
  ratioText: string | null;
}

export type CaptureState =
  | "loaded"
  | "empty"
  | "missing"
  | "unvisited"
  | "partial"
  | "restricted"
  | "timeout"
  | "error"
  | "unknown";

export interface ModuleCaptureStatus {
  state: CaptureState;
  expected: number | null;
  collected: number;
  pages?: number | null;
  visitedPages?: number;
  timeRange?: { start: string | null; end: string | null } | null;
  retryable?: boolean;
  note?: string;
  retries?: number;
  pageStats?: Array<{
    page: number;
    rawRows: number;
    validRows: number;
    uniqueRecords: number;
    collectedUnique?: number;
    fingerprint: string;
  }>;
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
  website?: string | null;
  shareholders: string[];
  personnelChanges: PersonnelChangeRecord[];
  changeRecords: ChangeRecord[];
  shareholderChanges?: ShareholderChangeRecord[];
  executives: Array<{ name: string; role: string | null }>;
  sourceUrl: string;
  source?: DataSource;
  sourceFrameUrl?: string;
  capturedAt: number;
  missingFields: string[];
  emptyFields?: string[];
  warnings: string[];
  creditCode?: string | null;
  companyType?: string | null;
  registeredCapital?: string | null;
  businessScope?: string | null;
  formerNames?: string[];
  shareholderDetails?: ShareholderDetail[];
  actualControllers?: ActualControllerInfo[];
  beneficialOwners?: BeneficialOwnerInfo[];
  beneficialShareholders?: BeneficialShareholderInfo[];
  outboundInvestments?: EquityInvestment[];
  branches?: BranchInfo[];
  groupAffiliations?: GroupAffiliation[];
  addressRecords?: AddressRecord[];
  biddingRecords?: BiddingRecord[];
  administrativeLicenses?: AdministrativeLicense[];
  customers?: CustomerRecord[];
  recruitmentRecords?: RecruitmentRecord[];
  qualificationCertificates?: QualificationCertificate[];
  annualReportLinks?: AnnualReportLink[];
  partners?: PartnerInfo[];
  websiteRecords?: WebsiteRecord[];
  intellectualPropertyRecords?: IntellectualPropertyRecord[];
  judicialRecords?: JudicialRecord[];
  guaranteeRecords?: GuaranteeRecord[];
  financingRecords?: FinancingRecord[];
  sourceSnapshots?: Partial<Record<DataSource, CompanyCapture>>;
  sourceConflicts?: SourceConflict[];
  moduleStatus?: Record<string, ModuleCaptureStatus>;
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
  | "addressExact"
  | "addressHierarchy"
  | "historicalAddress"
  | "statusAttention"
  | "historicalOverlap"
  | "historicalOverlapPossible"
  | "historicalSequential"
  | "equityDirect"
  | "commonCorporateShareholder"
  | "commonControl"
  | "equityPath"
  | "commonController"
  | "commonBeneficialOwner"
  | "branchRelation"
  | "commonPartner"
  | "commonInvestment"
  | "shareholderHistory"
  | "commonBidding"
  | "commonLicense"
  | "commonBusinessScope"
  | "commonPersonnelTeam"
  | "commonRecruitment"
  | "commonWebsite";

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
  ruleId?: string;
  ruleVersion?: string;
  factKey?: string;
  identityStatus?: string;
  evidenceConfidence?: "exact" | "high" | "medium" | "low";
  relationType?: string;
  effectivePeriod?: { start: string | null; end: string | null } | null;
  asOfPurchaseStatus?: "valid" | "possible" | "sequential" | "current_only" | "unknown";
  asOfPurchaseNote?: string;
  sourceRefs?: EvidenceSourceRef[];
  originalText?: string;
  riskPriority?: "H" | "M" | "L" | "info" | "dedup";
  reviewStatus?: "unreviewed" | "confirmed" | "excluded";
  exclusionReason?: string;
  centralAddressHint?: boolean;
  crossSourceVerified?: boolean;
}

export interface EvidenceSourceRef {
  companyId: string;
  url: string;
  section: string;
  capturedAt: number;
  rawText?: string;
  source?: DataSource;
  module?: string;
  announcementId?: string | null;
  announcementUrl?: string | null;
  historicalYear?: number | null;
  recordLabel?: string;
}

export interface PairAssessment {
  companyIds: [string, string];
  companyNames: [string, string];
  riskLevel: RiskLevel;
  strongHits: number;
  suspiciousHits: number;
  highAttention: number;
  evidenceIds: string[];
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
  pairAssessments?: PairAssessment[];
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

export interface ReviewSetMessage {
  type: "review.set";
  recordId: string;
  evidenceId: string;
  status: "unreviewed" | "confirmed" | "excluded";
  reason?: string;
}

export type ReviewSetResult = MessageResponse<"review.set.result", { record: HistoryRecord }>;

export interface ProjectsListMessage {
  type: "projects.list";
}

export type ProjectsListResult = MessageResponse<"projects.list.result", { projects: AuditProject[] }>;

export interface ProjectSaveMessage {
  type: "projects.save";
  project: AuditProject;
}

export type ProjectSaveResult = MessageResponse<"projects.save.result", { projects: AuditProject[] }>;

export interface ProjectDeleteMessage {
  type: "projects.delete";
  projectId: string;
}

export type ProjectDeleteResult = MessageResponse<"projects.delete.result", { projects: AuditProject[] }>;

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
  | ProjectsListMessage
  | ProjectsListResult
  | ProjectSaveMessage
  | ProjectSaveResult
  | ProjectDeleteMessage
  | ProjectDeleteResult
  | ReviewSetMessage
  | ReviewSetResult;

export type ExtensionRequest =
  | CaptureCurrentPageRequest
  | CaptureUpdateRequest
  | CapturesListMessage
  | CapturesClearMessage
  | ComparisonGenerateMessage
  | HistoryListMessage
  | HistoryGetMessage
  | DetailOpenMessage
  | ProjectsListMessage
  | ProjectSaveMessage
  | ProjectDeleteMessage
  | ReviewSetMessage;

export type ExtensionResult =
  | CaptureCurrentPageResult
  | CaptureUpdateResult
  | CapturesListResult
  | CapturesClearResult
  | ComparisonGenerateResult
  | HistoryListResult
  | HistoryGetResult
  | DetailOpenResult
  | ProjectsListResult
  | ProjectSaveResult
  | ProjectDeleteResult
  | ReviewSetResult;
