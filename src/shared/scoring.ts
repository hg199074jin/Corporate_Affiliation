import type { EvidenceItem, EvidenceKind, RiskLevel } from "./types";

const PERSON_STRONG_KINDS: ReadonlySet<EvidenceKind> = new Set([
  "legalRepresentative",
  "samePersonName",
  "historicalOverlap",
  "commonController",
  "commonBeneficialOwner",
  "commonControl",
]);

const CONTACT_OR_ADDRESS_KINDS: ReadonlySet<EvidenceKind> = new Set([
  "exactPhone",
  "phoneTail",
  "exactEmail",
  "emailDomain",
  "addressSimilarity",
  "addressExact",
  "addressHierarchy",
  "historicalAddress",
]);

const IDENTITY_FACT_KINDS: ReadonlySet<EvidenceKind> = new Set([
  "legalRepresentative",
  "samePersonName",
  "historicalOverlap",
  "historicalOverlapPossible",
  "historicalSequential",
  "commonControl",
  "commonController",
  "commonBeneficialOwner",
  "commonCorporateShareholder",
  "commonPartner",
]);

const AUXILIARY_FACT_KINDS: ReadonlySet<EvidenceKind> = new Set([
  "commonBusinessScope",
  "commonPersonnelTeam",
]);

const RISK_ORDER: Record<RiskLevel, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
};

export interface ScoredEvidenceFacts {
  riskLevel: RiskLevel;
  strongFacts: EvidenceItem[];
  suspiciousFacts: EvidenceItem[];
  highAttentionCount: number;
  hasPersonStrong: boolean;
  hasContactOrAddress: boolean;
}

/**
 * 按基础事实去重后评分：同一姓名多角色、同一联系方式多来源只计一次；
 * 派生辅助线索不计入风险等级；经营状态高关注单独统计，不抬高关联等级。
 */
export function scoreEvidenceFacts(evidence: EvidenceItem[]): ScoredEvidenceFacts {
  const facts = new Map<string, { item: EvidenceItem; rank: number }>();
  let highAttentionCount = 0;

  for (const item of evidence) {
    if (item.reviewStatus === "excluded") {
      continue;
    }
    if (item.strength === "statusAttention") {
      highAttentionCount += 1;
      continue;
    }
    if (AUXILIARY_FACT_KINDS.has(item.kind)) {
      continue;
    }

    const key = riskFactKey(item);
    const rank = item.strength === "strong" ? 2 : 1;
    const existing = facts.get(key);
    if (!existing || rank > existing.rank || (rank === existing.rank && item.id < existing.item.id)) {
      facts.set(key, { item, rank });
    }
  }

  const uniqueFacts = Array.from(facts.values()).map((entry) => entry.item);
  const strongFacts = uniqueFacts.filter((item) => item.strength === "strong");
  const suspiciousFacts = uniqueFacts.filter((item) => item.strength === "suspicious");
  const hasPersonStrong = strongFacts.some((item) => PERSON_STRONG_KINDS.has(item.kind));
  const hasContactOrAddress = uniqueFacts.some((item) => CONTACT_OR_ADDRESS_KINDS.has(item.kind));

  let riskLevel: RiskLevel = "none";
  if (
    strongFacts.length >= 2 ||
    (hasPersonStrong && hasContactOrAddress)
  ) {
    riskLevel = "high";
  } else if (strongFacts.length === 1 || suspiciousFacts.length >= 2) {
    riskLevel = "medium";
  } else if (suspiciousFacts.length === 1) {
    riskLevel = "low";
  }

  return {
    riskLevel,
    strongFacts,
    suspiciousFacts,
    highAttentionCount,
    hasPersonStrong,
    hasContactOrAddress,
  };
}

export function riskFactKey(item: EvidenceItem): string {
  const normalized = item.matchedValue
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .toLowerCase();
  const suffix = normalized || item.id;

  switch (item.kind) {
    case "exactPhone":
      return `phone:${item.matchedValue.replace(/\D/g, "") || suffix}`;
    case "phoneTail":
      return `phone-tail:${item.matchedValue.replace(/\D/g, "") || suffix}`;
    case "exactEmail":
      return `email:${suffix}`;
    case "emailDomain":
      return `email-domain:${suffix}`;
    case "addressExact":
    case "addressHierarchy":
    case "addressSimilarity":
    case "historicalAddress":
      return `address:${suffix}`;
    case "equityDirect":
      return `equity-direct:${suffix}`;
    case "branchRelation":
      return `branch:${suffix}`;
    case "commonInvestment":
      return `common-investment:${suffix}`;
    case "commonBidding":
      return `bidding:${suffix}`;
    case "commonLicense":
      return `license:${suffix}`;
    case "equityPath":
      return `equity-path:${suffix}`;
    case "shareholderHistory":
      return `shareholder-history:${suffix}`;
    default:
      return IDENTITY_FACT_KINDS.has(item.kind) ? `identity:${suffix}` : `${item.kind}:${suffix}`;
  }
}

export function maxRiskLevel(levels: RiskLevel[]): RiskLevel {
  return levels.reduce<RiskLevel>(
    (highest, level) => (RISK_ORDER[level] > RISK_ORDER[highest] ? level : highest),
    "none",
  );
}
