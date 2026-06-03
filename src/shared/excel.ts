import * as XLSX from "xlsx";
import type { ComparisonResult, EvidenceItem, EvidenceStrength, RiskLevel } from "./types";

const SHEET_NAMES = {
  conclusion: "比对结论",
  evidence: "证据明细",
  raw: "原始采集数据",
} as const;

export function buildComparisonWorkbook(result: ComparisonResult): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(buildConclusionRows(result)), SHEET_NAMES.conclusion);
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(buildEvidenceRows(result.evidence)), SHEET_NAMES.evidence);
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(buildRawRows(result)), SHEET_NAMES.raw);

  return workbook;
}

function buildConclusionRows(result: ComparisonResult): Array<Record<string, string | number>> {
  return [
    {
      已采集企业数量: result.companies.length,
      涉及企业名称列表: result.companies.map((company) => company.companyName).join("、"),
      整体判断: result.conclusion,
      风险等级: riskLevelLabel(result.riskLevel),
      命中摘要: result.summary,
      高度关注事项: result.statusAttentionHits
        .map((item) => `${item.companyNames.join("、")}：${item.matchedValue}${item.details ? `（${item.details}）` : ""}`)
        .join("；"),
      采集时间: new Date(result.comparedAt).toISOString(),
      来源网址: result.companies.map((company) => company.sourceUrl).join("、"),
    },
  ];
}

function buildEvidenceRows(evidence: EvidenceItem[]): Array<Record<string, string>> {
  return evidence.flatMap((item) =>
    item.companyNames.map((companyName, index) => ({
      比对字段: item.fieldLabel,
      涉及企业: companyName,
      字段值: item.originalValues[index] ?? item.matchedValue,
      命中对象: item.matchedValue,
      判断类型: judgmentTypeLabel(item.strength, item.originalValues, index),
      命中说明: item.description,
      来源页面: item.companyIds.length > 0 ? findSourceUrl(item, index) : "",
    })),
  );
}

function buildRawRows(result: ComparisonResult): Array<Record<string, string | number>> {
  return result.companies.map((company) => ({
    企业名称: company.companyName,
    登记状态: company.status ?? "",
    注销吊销异常状态时间: company.statusAttention?.date ?? company.abnormalDate ?? "",
    法定代表人: company.legalRepresentative ?? "",
    注册地址: company.address ?? "",
    联系电话列表: company.phones.join("、"),
    邮箱列表: getEmails(company).join("、"),
    股东名称列表: (company.shareholders ?? []).join("、"),
    主要人员列表: company.executives.map((person) => `${person.name}${person.role ? `（${person.role}）` : ""}`).join("、"),
    URL: company.sourceUrl,
    采集时间: new Date(company.capturedAt).toISOString(),
  }));
}

function getEmails(company: ComparisonResult["companies"][number]): string[] {
  return company.emails?.length ? company.emails : company.email ? [company.email] : [];
}

function findSourceUrl(item: EvidenceItem, index: number): string {
  const descriptionMatch = item.description.match(/https?:\/\/\S+/);
  return descriptionMatch ? descriptionMatch[0] : "";
}

function riskLevelLabel(level: RiskLevel): string {
  return (
    {
      high: "高风险",
      medium: "中风险",
      low: "低风险/待核实",
      none: "未发现明显关联",
    } satisfies Record<RiskLevel, string>
  )[level];
}

function judgmentTypeLabel(strength: EvidenceStrength, originalValues: string[], index: number): string {
  const value = originalValues[index];
  if (!value) {
    return "字段缺失";
  }
  return (
    {
      strong: "强命中",
      suspicious: "疑似命中",
      statusAttention: "高度关注",
    } satisfies Record<EvidenceStrength, string>
  )[strength];
}
