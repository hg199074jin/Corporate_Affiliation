import { coreDetail, parseAddress } from "./address";
import type { EvidenceItem, EvidenceKind, RiskLevel } from "./types";

const PERSON_STRONG_KINDS: ReadonlySet<EvidenceKind> = new Set([
  "legalRepresentative",
  "samePersonName",
  "historicalOverlap",
  "commonController",
  "commonBeneficialOwner",
  "commonControl",
]);

const INDEPENDENT_UPGRADE_CONTACT_KINDS: ReadonlySet<EvidenceKind> = new Set([
  "exactPhone",
  "exactEmail",
  "addressExact",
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
  hasIndependentContactOrAddress: boolean;
}

export function isAuxiliaryFactKind(kind: EvidenceKind): boolean {
  return AUXILIARY_FACT_KINDS.has(kind);
}

/**
 * 按基础事实去重后评分：同一姓名多角色、同一联系方式多来源只计一次；
 * 派生辅助线索不计入风险等级；经营状态高关注单独统计，不抬高关联等级。
 * 只有非弱化的独立联系方式/地址与人员强命中同时成立时，才允许该组合直接达到高风险。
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
  const hasIndependentContactOrAddress = strongFacts.some(
    (item) => INDEPENDENT_UPGRADE_CONTACT_KINDS.has(item.kind) && !item.centralAddressHint,
  );

  let riskLevel: RiskLevel = "none";
  if (strongFacts.length >= 2 || (hasPersonStrong && hasIndependentContactOrAddress)) {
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
    hasIndependentContactOrAddress,
  };
}

export function riskFactKey(item: EvidenceItem): string {
  if (item.factKey) {
    return item.factKey;
  }
  if (item.kind === "equityDirect") {
    const directional = equityFactKeyFromDisplay(item.originalText ?? "");
    if (directional) {
      return directional;
    }
  }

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
      return addressFactKey(item);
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

function equityFactKeyFromDisplay(value: string): string | null {
  const [fromRaw, toRaw] = value.split("→");
  if (!fromRaw || !toRaw) {
    return null;
  }
  const normalize = (part: string): string =>
    part
      .replace(/（.*$/, "")
      .replace(/\(.*$/, "")
      .replace(/^分支机构\s*/, "")
      .normalize("NFKC")
      .replace(/\s+/g, "")
      .toLowerCase();
  const from = normalize(fromRaw);
  const to = normalize(toRaw);
  return from && to ? `equity:${from}->${to}` : null;
}

function canonicalAddress(value: string): string {
  const parts = parseAddress(value);
  const core = coreDetail(parts);
  return core || parts.normalized || value.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function addressFactKey(item: EvidenceItem): string {
  const values = item.originalValues
    .map((value) => canonicalAddress(value ?? ""))
    .filter(Boolean)
    .slice(0, 2);
  if (values.length < 2) {
    const splitValues = item.matchedValue
      .split(/\s*↔\s*/)
      .map(canonicalAddress)
      .filter(Boolean)
      .slice(0, 2);
    if (splitValues.length > values.length) {
      values.splice(0, values.length, ...splitValues);
    }
  }
  const unique = Array.from(new Set(values)).sort();
  return unique.length > 0 ? `address:${unique.join("~")}` : `address:${item.id}`;
}

export function maxRiskLevel(levels: RiskLevel[]): RiskLevel {
  return levels.reduce<RiskLevel>(
    (highest, level) => (RISK_ORDER[level] > RISK_ORDER[highest] ? level : highest),
    "none",
  );
}

export function associationPairIds(item: EvidenceItem): [string, string] | null {
  if (item.reviewStatus === "excluded" || item.strength === "statusAttention") {
    return null;
  }
  const ids = Array.from(new Set(item.companyIds));
  if (ids.length !== 2) {
    return null;
  }
  ids.sort();
  return [ids[0], ids[1]];
}

/**
 * 总体风险与企业对评分共用此归组：只有恰好涉及两家企业的证据才形成直接企业对事实。
 * 涉及三家及以上主体的事实不假定适用于簇内每一对，不参与全局或企业对关联风险计分。
 */
export function groupAssociationEvidenceByPair(evidence: EvidenceItem[]): Map<string, EvidenceItem[]> {
  const groups = new Map<string, EvidenceItem[]>();
  for (const item of evidence) {
    const ids = associationPairIds(item);
    if (!ids) {
      continue;
    }
    const key = ids.join("|");
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}

export function evidenceAppliesToPair(item: EvidenceItem, firstId: string, secondId: string): boolean {
  if (item.reviewStatus === "excluded") {
    return false;
  }
  const ids = Array.from(new Set(item.companyIds));
  if (item.strength === "statusAttention") {
    return ids.some((id) => id === firstId || id === secondId);
  }
  return ids.length === 2 && ids.includes(firstId) && ids.includes(secondId);
}
