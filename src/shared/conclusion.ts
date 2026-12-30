import { getCompanyDisplayName } from "./format";
import { buildCompanyCoverageWarning } from "./coverage";
import { RISK_LABELS } from "./labels";
import {
  groupAssociationEvidenceByPair,
  isAuxiliaryFactKind,
  maxRiskLevel,
  scoreEvidenceFacts,
} from "./scoring";
import type { CompanyCapture, ComparisonResult, EvidenceItem, RiskLevel } from "./types";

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
  "commonRecruitment",
  "commonWebsite",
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
  const sources = new Set(
    result.companies.flatMap((company) =>
      company.sourceSnapshots
        ? Object.keys(company.sourceSnapshots)
        : [company.source ?? "riskbird"],
    ),
  );
  const sourceText =
    sources.has("cicpa") && sources.has("riskbird")
      ? "风鸟/中注协企业数据库（同花顺）公开网页信息"
      : sources.has("cicpa")
        ? "中注协企业数据库（同花顺）公开网页信息"
        : "风鸟免费网页公开信息";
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
    `核查口径：以上为基于${sourceText}的关联筛查线索，不代表法定关联方或违法认定；第三方聚合快照仅作辅助取证，必要时回查官方公示或原始文书；字段未采集/未展示不等于没有关联，请结合业务发生日期与原始资料核实。`,
  ].join("\n");
}

export function buildComparisonConclusion(companies: CompanyCapture[], evidence: EvidenceItem[]): BuiltConclusion {
  const activeEvidence = evidence.filter((item) => item.reviewStatus !== "excluded");
  const statusAttentionHits = activeEvidence.filter((item) => item.strength === "statusAttention");
  const auxiliaryCount = activeEvidence.filter(
    (item) => item.strength !== "statusAttention" && isAuxiliaryFactKind(item.kind),
  ).length;
  const pairGroups = groupAssociationEvidenceByPair(activeEvidence);
  const pairScores = Array.from(pairGroups.values()).map(scoreEvidenceFacts);
  const riskLevel = maxRiskLevel(pairScores.map((score) => score.riskLevel));
  const strongCount = pairScores.reduce((total, score) => total + score.strongFacts.length, 0);
  const suspiciousCount = pairScores.reduce((total, score) => total + score.suspiciousFacts.length, 0);
  const scope = companies.map(getCompanyDisplayName).join("、") || "当前企业";
  const coverageWarnings = companies
    .map((company) => buildCompanyCoverageWarning(company))
    .filter((warning): warning is string => Boolean(warning));
  const warnings = Array.from(new Set([...companies.flatMap((company) => company.warnings), ...coverageWarnings]));
  const coverageNote =
    coverageWarnings.length > 0
      ? "另存在采集缺口，未取得部分不能视为0条，不能据此排除关联，请重试采集后再核查。"
      : "";

  if (riskLevel === "none") {
    const hasAuxiliary = auxiliaryCount > 0;
    const statusNote =
      statusAttentionHits.length > 0
        ? `另存在${statusAttentionHits.length}项企业状态高关注事项：${statusAttentionHits
            .map((item) => `${item.fieldLabel}：${item.description}`)
            .join("；")}。`
        : "";
    const baseSummary = hasAuxiliary ? "仅发现辅助线索，不构成明显关联" : "未发现明显关联";
    const extras: string[] = [];
    if (statusAttentionHits.length > 0) {
      extras.push(`存在${statusAttentionHits.length}项高关注状态`);
    }
    if (coverageWarnings.length > 0) {
      extras.push("存在采集缺口，不能排除关联");
    }
    const baseConclusion = hasAuxiliary
      ? `本次比对范围为${scope}。仅发现辅助线索，不构成明显关联，相关线索已列入证据明细供参考。`
      : `本次比对范围为${scope}。基于已采集字段，未发现明显关联线索。`;
    return {
      riskLevel,
      summary: extras.length > 0 ? `${baseSummary}，${extras.join("，")}` : baseSummary,
      conclusion: `${baseConclusion}${statusNote}${coverageNote}建议结合业务合同、资金流水、发票流向进一步核查。`,
      warnings,
    };
  }

  const matchedFacts = buildEvidenceFactSentences(activeEvidence, companies).slice(0, 5).join("；");
  const riskLabel = RISK_LABELS[riskLevel];

  return {
    riskLevel,
    summary: `${riskLabel}，发现${strongCount}项强关联、${suspiciousCount}项疑似关联、${statusAttentionHits.length}项高关注状态（强/疑似为参与评分的独立去重事实；高关注状态及归并/辅助线索独立展示，不参与关联等级）。`,
    conclusion: `本次比对范围为${scope}。${riskLabel}：${matchedFacts}。${coverageNote}建议进一步核查相关企业的实际控制人、联系方式、办公地址、资金往来和交易真实性。`,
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
