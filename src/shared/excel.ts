import * as XLSX from "xlsx";
import { formatPersonnelChanges, getEmails } from "./format";
import { RISK_LABELS, STRENGTH_LABELS } from "./labels";
import type { CompanyCapture, ComparisonResult, EvidenceItem } from "./types";

const SHEET_NAMES = {
  conclusion: "比对结论",
  evidence: "证据明细",
  raw: "原始采集数据",
} as const;

interface EvidenceFieldDefinition {
  fieldLabel: string;
  evidenceKinds: readonly EvidenceItem["kind"][];
  hasValue: (company: CompanyCapture) => boolean;
  value: (company: CompanyCapture) => string;
}

const EVIDENCE_FIELD_DEFINITIONS: readonly EvidenceFieldDefinition[] = [
  {
    fieldLabel: "法定代表人",
    evidenceKinds: ["legalRepresentative"],
    hasValue: (company) => Boolean(company.legalRepresentative?.trim()),
    value: (company) => company.legalRepresentative ?? "",
  },
  {
    fieldLabel: "联系电话",
    evidenceKinds: ["exactPhone", "phoneTail"],
    hasValue: (company) => company.phones.length > 0,
    value: (company) => company.phones.join("、"),
  },
  {
    fieldLabel: "电子邮箱",
    evidenceKinds: ["exactEmail", "emailDomain"],
    hasValue: (company) => getEmails(company).length > 0,
    value: (company) => getEmails(company).join("、"),
  },
  {
    fieldLabel: "注册地址",
    evidenceKinds: ["addressSimilarity"],
    hasValue: (company) => Boolean(company.address?.trim()),
    value: (company) => company.address ?? "",
  },
  {
    fieldLabel: "人员/股东",
    evidenceKinds: ["samePersonName", "historicalOverlap", "historicalOverlapPossible"],
    hasValue: (company) => company.executives.length > 0 || (company.shareholders?.length ?? 0) > 0,
    value: (company) =>
      [
        ...company.executives.map((person) => `${person.name}${person.role ? `（${person.role}）` : ""}`),
        ...(company.shareholders ?? []),
      ].join("、"),
  },
  {
    fieldLabel: "企业状态",
    evidenceKinds: ["statusAttention"],
    hasValue: (company) => Boolean(company.status?.trim()),
    value: (company) => company.status ?? "",
  },
];

export function buildComparisonWorkbook(result: ComparisonResult): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(buildConclusionRows(result)), SHEET_NAMES.conclusion);
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(buildEvidenceRows(result.evidence, result.companies)),
    SHEET_NAMES.evidence,
  );
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(buildRawRows(result)), SHEET_NAMES.raw);

  return workbook;
}

function buildConclusionRows(result: ComparisonResult): Array<Record<string, string | number>> {
  const statusAttentionHits = result.evidence.filter((item) => item.strength === "statusAttention");
  return [
    {
      已采集企业数量: result.companies.length,
      涉及企业名称列表: result.companies.map((company) => company.companyName).join("、"),
      整体判断: result.conclusion,
      风险等级: RISK_LABELS[result.riskLevel],
      命中摘要: result.summary,
      高度关注事项: statusAttentionHits
        .map((item) => `${item.companyNames.join("、")}：${item.matchedValue}${item.details ? `（${item.details}）` : ""}`)
        .join("；"),
      采集时间: new Date(result.comparedAt).toISOString(),
      来源网址: result.companies.map((company) => company.sourceUrl).join("、"),
    },
  ];
}

function buildEvidenceRows(evidence: EvidenceItem[], companies: CompanyCapture[]): Array<Record<string, string>> {
  const hitRows = evidence.flatMap((item) =>
    item.companyNames.map((companyName, index) => ({
      比对字段: item.fieldLabel,
      涉及企业: companyName,
      字段值: item.originalValues[index] ?? item.matchedValue,
      命中对象: item.matchedValue,
      判断类型: judgmentTypeLabel(item.strength, item.originalValues, index),
      命中说明: item.description,
      来源页面: findSourceUrl(item, index, companies),
    })),
  );

  const notHitRows = companies.flatMap((company) =>
    EVIDENCE_FIELD_DEFINITIONS.flatMap((field) => {
      const covered = evidence.some(
        (item) => field.evidenceKinds.includes(item.kind) && item.companyIds.includes(company.id),
      );
      if (covered) {
        return [];
      }

      const hasValue = field.hasValue(company);
      return [
        {
          比对字段: field.fieldLabel,
          涉及企业: company.companyName,
          字段值: field.value(company),
          命中对象: "",
          判断类型: hasValue ? "未命中" : "字段缺失",
          命中说明: hasValue ? "未发现与其他企业的命中项" : "页面未展示或采集失败，字段缺失",
          来源页面: company.sourceUrl,
        },
      ];
    }),
  );

  return [...hitRows, ...notHitRows];
}

function buildRawRows(result: ComparisonResult): Array<Record<string, string | number>> {
  return result.companies.map((company) => ({
    企业名称: company.companyName,
    登记状态: company.status ?? "",
    成立日期: company.establishmentDate ?? "",
    注销吊销异常状态时间: company.statusAttention?.date ?? "",
    法定代表人: company.legalRepresentative ?? "",
    注册地址: company.address ?? "",
    联系电话列表: company.phones.join("、"),
    邮箱列表: getEmails(company).join("、"),
    股东名称列表: (company.shareholders ?? []).join("、"),
    主要人员列表: company.executives.map((person) => `${person.name}${person.role ? `（${person.role}）` : ""}`).join("、"),
    历史人员变更: formatPersonnelChanges(company.personnelChanges),
    URL: company.sourceUrl,
    采集时间: new Date(company.capturedAt).toISOString(),
  }));
}

function findSourceUrl(item: EvidenceItem, index: number, companies: CompanyCapture[]): string {
  const companyId = item.companyIds[index];
  return companies.find((company) => company.id === companyId)?.sourceUrl ?? "";
}

function judgmentTypeLabel(strength: EvidenceItem["strength"], originalValues: string[], index: number): string {
  const value = originalValues[index];
  if (!value) {
    return "字段缺失";
  }
  return STRENGTH_LABELS[strength];
}
