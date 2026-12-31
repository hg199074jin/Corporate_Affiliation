import type { CompanyCapture, ModuleCaptureStatus } from "./types";

const MODULE_LABELS: Record<string, string> = {
  shareholders: "股东信息",
  actualControllers: "实际控制人",
  beneficialOwners: "受益所有人",
  beneficialShareholders: "受益股东",
  executives: "高级职员/企业高管",
  basicExecutives: "基本信息高级职员",
  outboundInvestments: "对外投资",
  branches: "分支机构",
  groupAffiliations: "所属集团",
  partners: "合伙人",
  biddingRecords: "招投标",
  administrativeLicenses: "行政许可",
  customers: "客户",
  recruitmentRecords: "招聘信息",
  qualificationCertificates: "资质证书",
  annualReportLinks: "企业年报",
  changeRecords: "变更信息",
  websiteRecords: "网站备案（中注协）",
  intellectualPropertyRecords: "知识产权（中注协）",
  judicialRecords: "司法风险（中注协）",
  guaranteeRecords: "担保/质押/抵押（中注协）",
  financingRecords: "融资信息（中注协）",
};

export const CAPTURE_STATE_LABELS: Record<string, string> = {
  loaded: "已完整采集",
  empty: "页面明确为空",
  missing: "未找到模块",
  unvisited: "未访问/未取得",
  partial: "部分采集",
  restricted: "权限限制",
  timeout: "加载超时",
  error: "采集失败",
  unknown: "状态未知",
};

export const CORE_COVERAGE_MODULES: ReadonlySet<string> = new Set([
  "shareholders",
  "executives",
  "actualControllers",
  "beneficialOwners",
  "beneficialShareholders",
  "changeRecords",
  "outboundInvestments",
  "branches",
  "groupAffiliations",
  "biddingRecords",
  "administrativeLicenses",
  "customers",
  "annualReportLinks",
  "recruitmentRecords",
  "qualificationCertificates",
]);

export function formatModuleLabel(moduleName: string): string {
  return MODULE_LABELS[moduleName] ?? moduleName;
}

export function formatCaptureState(state: string): string {
  return CAPTURE_STATE_LABELS[state] ?? state;
}

export function isCoverageGap(status: ModuleCaptureStatus, moduleName?: string): boolean {
  if (["partial", "timeout", "restricted", "error", "missing", "unvisited"].includes(status.state)) {
    return true;
  }
  if (status.state === "unknown") {
    if (status.expected !== null && status.expected > 0) {
      return true;
    }
    return Boolean(moduleName && CORE_COVERAGE_MODULES.has(moduleName));
  }
  return false;
}

export function formatModuleCoverage(moduleName: string, status: ModuleCaptureStatus): string {
  const label = formatModuleLabel(moduleName);
  const state = formatCaptureState(status.state);
  const count =
    status.expected !== null
      ? `已采${status.collected}/${status.expected}条`
      : `已采${status.collected}条（总数未展示）`;
  const pages =
    status.pages !== null && status.pages !== undefined && status.pages > 0
      ? `，${status.visitedPages ?? 0}/${status.pages}页`
      : "";
  const range =
    status.timeRange && (status.timeRange.start || status.timeRange.end)
      ? `，${status.timeRange.start ?? "?"}至${status.timeRange.end ?? "?"}`
      : "";
  return `${label}：${state}，${count}${pages}${range}`;
}

export function buildCompanyCoverageWarning(company: CompanyCapture): string | null {
  const entries = Object.entries(company.moduleStatus ?? {}).filter(([moduleName, status]) =>
    isCoverageGap(status, moduleName),
  );
  if (entries.length === 0) {
    return null;
  }
  const name = company.companyName || "当前企业";
  const details = entries
    .map(([moduleName, status]) => {
      const count =
        status.expected !== null
          ? `${status.collected}/${status.expected}`
          : `${status.collected}`;
      const pages =
        status.pages !== null && status.pages !== undefined && status.pages > 0
          ? `，${status.visitedPages ?? 0}/${status.pages}页`
          : "";
      const retry = status.retryable ? "，可重试" : "";
      return `${formatModuleLabel(moduleName)}(${formatCaptureState(status.state)}，${count}${pages}${retry})`;
    })
    .join("、");
  return `${name}存在采集缺口：${details}；未取得部分不能视为0条，不能据此排除关联`;
}
