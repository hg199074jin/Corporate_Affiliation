import { getCompanyDisplayName } from "./format";
import { RISK_LABELS } from "./labels";
import type { CompanyCapture, ComparisonResult, EvidenceItem, RiskLevel } from "./types";

const PERSON_KINDS: ReadonlySet<EvidenceItem["kind"]> = new Set([
  "legalRepresentative",
  "samePersonName",
  "historicalOverlap",
  "commonController",
  "commonBeneficialOwner",
  "commonControl",
]);
const CONTACT_OR_ADDRESS_KINDS: ReadonlySet<EvidenceItem["kind"]> = new Set([
  "exactPhone",
  "phoneTail",
  "exactEmail",
  "emailDomain",
  "addressSimilarity",
  "addressExact",
  "addressHierarchy",
  "historicalAddress",
]);

const PAIR_SPECIFIC_KINDS: ReadonlySet<EvidenceItem["kind"]> = new Set([
  "historicalOverlap",
  "historicalOverlapPossible",
  "historicalSequential",
  "addressExact",
  "addressHierarchy",
  "historicalAddress",
  "equityDirect",
  "commonCorporateShareholder",
  "commonControl",
  "commonController",
  "commonBeneficialOwner",
  "branchRelation",
  "commonPartner",
  "commonInvestment",
  "commonBidding",
  "commonLicense",
  "commonBusinessScope",
  "commonPersonnelTeam",
]);

export interface BuiltConclusion {
  riskLevel: RiskLevel;
  summary: string;
  conclusion: string;
  warnings: string[];
}

interface EvidenceFact {
  key: string;
  kind: EvidenceItem["kind"];
  fieldLabel: string;
  matchedValue: string;
  description: string;
  companyIds: Set<string>;
}

export function buildCopyConclusionText(result: ComparisonResult): string {
  const scope = result.companies.map((company) => company.companyName).join("、");
  const activeEvidence = result.evidence.filter((item) => item.reviewStatus !== "excluded");
  const matchedFacts =
    activeEvidence.length > 0
      ? activeEvidence.map((item, index) => `${index + 1}. ${item.fieldLabel}：${item.description}`).join("\n")
      : "未发现明显关联线索。";
  const statusAttentionHits = activeEvidence.filter((item) => item.strength === "statusAttention");
  const statusFacts = statusAttentionHits.length > 0 ? statusAttentionHits.map((item) => item.description).join("；") : "无。";
  const excludedCount = result.evidence.length - activeEvidence.length;

  return [
    `比对范围：${scope}`,
    `风险结论：${result.summary}`,
    `匹配事实：\n${matchedFacts}`,
    `高关注状态：${statusFacts}`,
    ...(excludedCount > 0 ? [`人工核查：已排除 ${excludedCount} 条证据（原始证据与排除决定保留在证据明细）。`] : []),
    "建议进一步核查：请结合实际控制人、联系方式、办公地址、资金流水、合同签署、发票开具和货物流向，对关联关系及交易真实性执行进一步核查。",
    "核查口径：以上为基于风鸟免费网页公开信息的关联筛查线索，不代表法定关联方或违法认定；字段未采集/未展示不等于没有关联，请结合业务发生日期与原始资料核实。",
  ].join("\n");
}

export function buildComparisonConclusion(companies: CompanyCapture[], evidence: EvidenceItem[]): BuiltConclusion {
  const strongHits = evidence.filter((item) => item.strength === "strong");
  const suspiciousHits = evidence.filter((item) => item.strength === "suspicious");
  const statusAttentionHits = evidence.filter((item) => item.strength === "statusAttention");
  const hasPersonStrongHit = strongHits.some((item) => PERSON_KINDS.has(item.kind));
  const hasContactOrAddressHit = evidence.some((item) => CONTACT_OR_ADDRESS_KINDS.has(item.kind));
  const riskLevel = decideRiskLevel(
    strongHits.length,
    suspiciousHits.length,
    statusAttentionHits.length,
    hasPersonStrongHit && hasContactOrAddressHit,
  );
  const scope = companies.map(getCompanyDisplayName).join("、") || "当前企业";
  const warnings = companies.flatMap((company) => company.warnings);

  if (riskLevel === "none") {
    const statusNote =
      statusAttentionHits.length > 0
        ? `另存在${statusAttentionHits.length}项企业状态高关注事项：${statusAttentionHits
            .map((item) => `${item.fieldLabel}：${item.description}`)
            .join("；")}。`
        : "";
    return {
      riskLevel,
      summary:
        statusAttentionHits.length > 0
          ? `未发现明显关联，存在${statusAttentionHits.length}项高关注状态`
          : "未发现明显关联",
      conclusion: `本次比对范围为${scope}。基于已采集字段，未发现明显关联线索。${statusNote}建议结合业务合同、资金流水、发票流向进一步核查。`,
      warnings,
    };
  }

  const matchedFacts = buildEvidenceFactSentences(evidence, companies).slice(0, 5).join("；");
  const riskLabel = RISK_LABELS[riskLevel];

  return {
    riskLevel,
    summary: `${riskLabel}，发现${strongHits.length}项强关联、${suspiciousHits.length}项疑似关联、${statusAttentionHits.length}项高关注状态。`,
    conclusion: `本次比对范围为${scope}。${riskLabel}：${matchedFacts}。建议进一步核查相关企业的实际控制人、联系方式、办公地址、资金往来和交易真实性。`,
    warnings,
  };
}

function buildEvidenceFactSentences(evidence: EvidenceItem[], companies: CompanyCapture[]): string[] {
  const facts = new Map<string, EvidenceFact>();

  for (const item of evidence) {
    const key =
      PAIR_SPECIFIC_KINDS.has(item.kind)
        ? `${item.kind}:${item.matchedValue}:${item.companyIds.join("-")}`
        : `${item.kind}:${item.matchedValue}`;
    const existing = facts.get(key);
    if (existing) {
      for (const companyId of item.companyIds) {
        existing.companyIds.add(companyId);
      }
      continue;
    }

    facts.set(key, {
      key,
      kind: item.kind,
      fieldLabel: item.fieldLabel,
      matchedValue: item.matchedValue,
      description: item.description,
      companyIds: new Set(item.companyIds),
    });
  }

  return Array.from(facts.values()).map((fact) => formatEvidenceFact(fact, companies));
}

function formatEvidenceFact(fact: EvidenceFact, companies: CompanyCapture[]): string {
  const names = companies
    .filter((company) => fact.companyIds.has(company.id))
    .map(getCompanyDisplayName)
    .filter(Boolean)
    .join("、");
  const scope = names || "相关企业";
  const value = fact.matchedValue ? `（${fact.matchedValue}）` : "";

  switch (fact.kind) {
    case "legalRepresentative":
      return `${fact.fieldLabel}：${scope}一致${value}`;
    case "exactPhone":
      return `${fact.fieldLabel}：${scope}存在完全一致的联系电话${value}`;
    case "exactEmail":
      return `${fact.fieldLabel}：${scope}邮箱完全一致${value}`;
    case "samePersonName":
      return `${fact.fieldLabel}：${fact.description}`;
    case "phoneTail":
      return `${fact.fieldLabel}：${scope}联系电话尾号一致${value}`;
    case "addressSimilarity":
      return `${fact.fieldLabel}：${scope}注册地址存在相同关键片段${value}`;
    case "statusAttention":
      return `${fact.fieldLabel}：${fact.description}`;
    case "emailDomain":
      return `${fact.fieldLabel}：${scope}存在相同邮箱域名${value}`;
    case "historicalOverlap":
    case "historicalOverlapPossible":
      return `${fact.fieldLabel}：${fact.description}`;
    default:
      return `${fact.fieldLabel}：${fact.description}`;
  }
}

function decideRiskLevel(
  strongCount: number,
  suspiciousCount: number,
  statusAttentionCount: number,
  personWithFieldHit = false,
): RiskLevel {
  if (strongCount >= 2 || (strongCount >= 1 && statusAttentionCount >= 1) || personWithFieldHit) {
    return "high";
  }

  if (strongCount === 1 || suspiciousCount >= 2) {
    return "medium";
  }

  if (suspiciousCount === 1) {
    return "low";
  }

  return "none";
}
