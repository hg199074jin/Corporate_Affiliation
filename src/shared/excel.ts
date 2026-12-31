import * as XLSX from "xlsx";
import { formatCaptureState, formatModuleLabel } from "./coverage";
import { getCaptureSource, sourceLabel } from "./cicpa";
import { formatPersonnelChanges, getEmails } from "./format";
import { buildPeopleRoster } from "./roster";
import { RISK_LABELS, STRENGTH_LABELS } from "./labels";
import type { CompanyCapture, ComparisonResult, EvidenceItem } from "./types";

const SHEET_NAMES = {
  conclusion: "比对结论",
  evidence: "证据明细",
  raw: "原始采集数据",
  roster: "人员与股东清单",
  pairs: "企业对评分",
  coverage: "规则与覆盖",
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
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(buildRosterRows(result)), SHEET_NAMES.roster);
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(buildPairRows(result)), SHEET_NAMES.pairs);
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(buildCoverageRows(result)), SHEET_NAMES.coverage);

  return workbook;
}

function buildRosterRows(result: ComparisonResult): Array<Record<string, string>> {
  return buildPeopleRoster(result.companies).map((row) => ({
    姓名或名称: row.name,
    涉及企业: row.companyName,
    角色或职务: row.roles.join("；"),
    持股或受益比例: row.ratioText,
    类型: row.entityType,
    当前或历史: row.scopeText,
    跨企业同名: row.crossCompany ? "是" : "",
    数据来源: row.sourceText,
    来源栏目: row.sourceSections.join("；"),
    来源网址: row.sourceUrl,
  }));
}

function buildConclusionRows(result: ComparisonResult): Array<Record<string, string | number>> {
  const statusAttentionHits = result.evidence.filter(
    (item) => item.strength === "statusAttention" && item.reviewStatus !== "excluded",
  );
  return [
    {
      已采集企业数量: result.companies.length,
      涉及企业名称列表: result.companies.map((company) => company.companyName).join("、"),
      整体判断: result.conclusion,
      风险等级: RISK_LABELS[result.riskLevel],
      命中摘要: result.summary,
      企业对风险分布:
        (result.pairAssessments ?? [])
          .map((item) => `${item.companyNames.join("↔")}：${RISK_LABELS[item.riskLevel]}`)
          .join("；") || "—",
      高度关注事项: statusAttentionHits
        .map((item) => `${item.companyNames.join("、")}：${item.matchedValue}${item.details ? `（${item.details}）` : ""}`)
        .join("；"),
      采集时间: new Date(result.comparedAt).toISOString(),
      来源网址: result.companies.map((company) => company.sourceUrl).join("、"),
      数据来源: result.companies
        .map((company) => {
          const snapshots = Object.keys(company.sourceSnapshots ?? {});
          return snapshots.length > 0
            ? snapshots.map((source) => sourceLabel(source === "cicpa" ? "cicpa" : "riskbird")).join("+")
            : sourceLabel(getCaptureSource(company));
        })
        .join("、"),
    },
  ];
}

function buildEvidenceRows(evidence: EvidenceItem[], companies: CompanyCapture[]): Array<Record<string, string>> {
  const hitRows = evidence.flatMap((item) =>
    item.companyNames.map((companyName, index) => {
      const companyId = item.companyIds[index];
      const company = companies.find((entry) => entry.id === companyId);
      const allRefs = item.sourceRefs ?? [];
      const companyRefs = allRefs.filter((ref) => ref.companyId === companyId);
      const refs = companyRefs.length > 0 ? companyRefs : allRefs[index] ? [allRefs[index]] : [];
      const sourceRef = refs[0];
      const uniqueRefValue = (selector: (ref: NonNullable<typeof sourceRef>) => string | null | undefined): string =>
        Array.from(new Set(refs.map((ref) => selector(ref) ?? "").filter(Boolean))).join("；");
      return {
        比对字段: item.fieldLabel,
        涉及企业: companyName,
        字段值: item.originalValues[index] ?? item.matchedValue,
        命中对象: item.matchedValue,
        判断类型: judgmentTypeLabel(item.strength, item.originalValues, index),
        命中说明: item.description,
        数据来源:
          Array.from(
            new Set(
              refs.map((ref) => sourceLabel(ref.source === "cicpa" ? "cicpa" : "riskbird")),
            ),
          ).join("+") || (company ? sourceLabel(getCaptureSource(company)) : ""),
        跨源印证: item.crossSourceVerified ? "是（不重复计分）" : "",
        来源页面: uniqueRefValue((ref) => ref.url) || findSourceUrl(item, index, companies),
        来源模块: uniqueRefValue((ref) => ref.module ?? ref.section),
        公告ID: uniqueRefValue((ref) => ref.announcementId),
        公告链接: uniqueRefValue((ref) => ref.announcementUrl),
        历史年份: uniqueRefValue((ref) => (ref.historicalYear ? String(ref.historicalYear) : "")),
        原始记录: uniqueRefValue((ref) => ref.rawText) || item.originalText || "",
        规则ID: item.ruleId ?? "",
        规则版本: item.ruleVersion ?? "2.0",
        风险优先级: item.riskPriority ?? "",
        证据可信度: item.evidenceConfidence ?? "",
        身份口径: item.identityStatus ?? "",
        关系类型: item.relationType ?? "",
        采购时点状态: item.asOfPurchaseStatus ?? "",
        采购时点说明: item.asOfPurchaseNote ?? "",
        原始文本: item.originalText ?? "",
        人工核查状态: item.reviewStatus ?? "unreviewed",
        排除原因: item.exclusionReason ?? "",
      };
    }),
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
  return result.companies.flatMap((company) => {
    const snapshots = Object.entries(company.sourceSnapshots ?? {}).filter(([, snapshot]) => Boolean(snapshot)) as Array<
      ["riskbird" | "cicpa", CompanyCapture]
    >;
    if (snapshots.length === 0) {
      return [rawRow(company, getCaptureSource(company), company)];
    }
    return snapshots.map(([source, snapshot]) => rawRow(company, source, snapshot));
  });
}

function rawRow(
  company: CompanyCapture,
  source: "riskbird" | "cicpa",
  snapshot: CompanyCapture,
): Record<string, string | number> {
  return {
    数据来源: sourceLabel(source),
    企业名称: snapshot.companyName,
    登记状态: snapshot.status ?? "",
    成立日期: snapshot.establishmentDate ?? "",
    注销吊销异常状态时间: snapshot.statusAttention?.date ?? "",
    法定代表人: snapshot.legalRepresentative ?? "",
    注册地址: snapshot.address ?? "",
    联系电话列表: snapshot.phones.join("、"),
    邮箱列表: getEmails(snapshot).join("、"),
    股东名称列表: (snapshot.shareholders ?? []).join("、"),
    主要人员列表: snapshot.executives.map((person) => `${person.name}${person.role ? `（${person.role}）` : ""}`).join("、"),
    历史人员变更: formatPersonnelChanges(snapshot.personnelChanges),
    保留变更记录: (snapshot.changeRecords ?? [])
      .map((item) => `${item.date} ${item.item}：${item.before || "-"} → ${item.after || "-"}`)
      .join("；"),
    统一社会信用代码: snapshot.creditCode ?? "",
    企业类型: snapshot.companyType ?? "",
    注册资本: snapshot.registeredCapital ?? "",
    股东明细: (snapshot.shareholderDetails ?? [])
      .map((item) => `${item.name}（${item.entityType}${item.ratioText ? `，${item.ratioText}` : ""}）`)
      .join("、"),
    实际控制人: (snapshot.actualControllers ?? []).map((item) => item.name).join("、"),
    受益所有人: (snapshot.beneficialOwners ?? []).map((item) => item.name).join("、"),
    受益股东: (snapshot.beneficialShareholders ?? []).map((item) => item.name).join("、"),
    对外投资明细: (snapshot.outboundInvestments ?? [])
      .map((item) => `${item.companyName}${item.ratioText ? `（${item.ratioText}）` : ""}`)
      .join("、"),
    分支机构: (snapshot.branches ?? []).map((item) => `${item.name}${item.status ? `（${item.status}）` : ""}`).join("、"),
    所属集团: (snapshot.groupAffiliations ?? []).map((item) => item.groupName).join("、"),
    招投标记录: (snapshot.biddingRecords ?? []).map((item) => `${item.date ?? ""} ${item.title}`).join("；"),
    行政许可: (snapshot.administrativeLicenses ?? []).map((item) => `${item.certificateNo} ${item.name ?? ""}`).join("；"),
    招聘信息: (snapshot.recruitmentRecords ?? []).map((item) => `${item.publishDate ?? ""} ${item.position} ${item.location ?? ""}`).join("；"),
    资质证书: (snapshot.qualificationCertificates ?? []).map((item) => `${item.certificateNo} ${item.name ?? ""} ${item.status ?? ""}`).join("；"),
    官网: snapshot.website ?? "",
    网站备案: (snapshot.websiteRecords ?? [])
      .map((item) => `${item.domain}${item.icpNumber ? `（${item.icpNumber}）` : ""}`)
      .join("、"),
    知识产权记录: (snapshot.intellectualPropertyRecords ?? [])
      .map((item) => `${item.kind}:${item.identifier}${item.name ? ` ${item.name}` : ""}`)
      .join("；"),
    司法记录: (snapshot.judicialRecords ?? [])
      .map((item) => `${item.category}:${item.caseNo ?? item.title ?? ""}`)
      .join("；"),
    担保融资记录: [...(snapshot.guaranteeRecords ?? []).map((item) => `${item.kind}:${item.party ?? ""}/${item.counterparty ?? ""}`), ...(snapshot.financingRecords ?? []).map((item) => `融资:${item.eventDate ?? ""} ${item.title}`)].join("；"),
    URL: snapshot.sourceUrl,
    采集时间: new Date(snapshot.capturedAt).toISOString(),
    原始快照主体: source === getCaptureSource(company) ? "主快照" : "补充快照",
  };
}

function buildPairRows(result: ComparisonResult): Array<Record<string, string | number>> {
  return (result.pairAssessments ?? []).map((item) => ({
    企业A: item.companyNames[0],
    企业B: item.companyNames[1],
    风险等级: RISK_LABELS[item.riskLevel],
    强命中数: item.strongHits,
    疑似命中数: item.suspiciousHits,
    高关注数: item.highAttention,
    证据数量: item.evidenceIds.length,
    证据编号列表: item.evidenceIds.join("；"),
  }));
}

function buildCoverageRows(result: ComparisonResult): Array<Record<string, string | number>> {
  const rows: Array<Record<string, string | number>> = [];
  for (const company of result.companies) {
    for (const [moduleName, status] of Object.entries(company.moduleStatus ?? {})) {
      rows.push({
        企业名称: company.companyName,
        模块: formatModuleLabel(moduleName),
        模块标识: moduleName,
        状态: status.state,
        状态说明: formatCaptureState(status.state),
        预计条数: status.expected ?? "",
        已采条数: status.collected,
        总页数: status.pages ?? "",
        已访问页数: status.visitedPages ?? "",
        时间范围: status.timeRange
          ? `${status.timeRange.start ?? "?"}至${status.timeRange.end ?? "?"}`
          : "",
        可重试: status.retryable ? "是" : "",
        重试次数: status.retries ?? "",
        分页记录: (status.pageStats ?? [])
          .map(
            (page) =>
              `第${page.page}页:原始${page.rawRows}/有效${page.validRows}/唯一${page.uniqueRecords}${page.collectedUnique !== undefined ? `/累计${page.collectedUnique}` : ""}/指纹${page.fingerprint}`,
          )
          .join("；"),
        缺失字段: (company.missingFields ?? []).join("、"),
        告警: (company.warnings ?? []).join("；"),
        备注: status.note ?? "",
      });
    }
    if (!company.moduleStatus || Object.keys(company.moduleStatus).length === 0) {
      rows.push({
        企业名称: company.companyName,
        模块: "整体",
        模块标识: "overall",
        状态: "unknown",
        状态说明: formatCaptureState("unknown"),
        预计条数: "",
        已采条数: "",
        总页数: "",
        已访问页数: "",
        时间范围: "",
        可重试: "是",
        缺失字段: (company.missingFields ?? []).join("、"),
        告警: (company.warnings ?? []).join("；"),
        备注: "旧采集数据或未提供模块状态",
      });
    }
  }
  for (const warning of result.warnings ?? []) {
    rows.push({
      企业名称: "比对范围",
      模块: "warning",
      模块标识: "warning",
      状态: "warn",
      状态说明: "告警",
      预计条数: "",
      已采条数: "",
      总页数: "",
      已访问页数: "",
      时间范围: "",
      可重试: "",
      缺失字段: "",
      告警: warning,
      备注: "",
    });
  }
  return rows;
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
