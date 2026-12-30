import { buildComparisonConclusion } from "./conclusion";
import { compareAddresses as compareAddressParts, parseAddress } from "./address";
import { getCaptureSource } from "./cicpa";
import { consolidateCaptures } from "./sourceMerge";
import { getCompanyDisplayName } from "./format";
import { getPhoneTail, normalizeAddressTokens, normalizeEmail, normalizePersonName, normalizePhoneList } from "./normalize";
import { buildRoleIntervals, formatRoleInterval, type RoleInterval } from "./roleTimeline";
import {
  analyzeCurrentAddressDraft,
  analyzeBusinessScope,
  analyzeCommonPersonnelTeam,
  analyzeEquityAndControl,
  analyzeHistoricalAddresses,
  analyzeMultiHopEquityPaths,
  analyzePublicEvents,
  analyzeSharedWebsite,
  buildPairAssessments,
} from "./v2Rules";
import type {
  CompanyCapture,
  ComparisonResult,
  EvidenceItem,
  EvidenceKind,
  EvidenceSourceRef,
  RiskLevel,
} from "./types";

interface ComparablePerson {
  normalized: string;
  original: string;
  role: string;
  fromAssociatedPerson: boolean;
}

interface PreparedCompany {
  company: CompanyCapture;
  legalNormalized: string;
  phones: string[];
  phoneTails: string[];
  originalEmails: string[];
  normalizedEmails: string[];
  people: ComparablePerson[];
  addressTokens: string[];
  roleIntervals: RoleInterval[];
}

const PUBLIC_EMAIL_DOMAINS = new Set([
  "qq.com",
  "foxmail.com",
  "163.com",
  "126.com",
  "yeah.net",
  "188.com",
  "139.com",
  "189.cn",
  "21cn.com",
  "sina.com",
  "sina.cn",
  "sohu.com",
  "tom.com",
  "aliyun.com",
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "yahoo.com",
  "yahoo.com.cn",
  "yahoo.co.jp",
  "protonmail.com",
  "proton.me",
  "pm.me",
  "zoho.com",
  "fastmail.com",
  "gmx.com",
  "mail.com",
  "yandex.com",
  "mail.ru",
  "naver.com",
  "daum.net",
  "hanmail.net",
]);

export function compareCompanies(companies: CompanyCapture[], comparedAt = Date.now()): ComparisonResult {
  const evidence: EvidenceItem[] = [];
  companies = consolidateCaptures(companies);
  const prepared = new Map(companies.map((company) => [company.id, prepareCompany(company)]));

  for (const company of companies) {
    if (company.statusAttention) {
      evidence.push(
        makeEvidence({
          kind: "statusAttention",
          strength: "statusAttention",
          riskLevel: "high",
          companies: [company],
          fieldLabel: "企业状态",
          matchedValue: company.statusAttention.label,
          originalValues: [company.statusAttention.rawText],
          normalizedValues: [company.statusAttention.kind],
          description: formatStatusAttentionDescription(company),
        }),
      );
    }
  }

  for (let firstIndex = 0; firstIndex < companies.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < companies.length; secondIndex += 1) {
      const firstPrepared = prepared.get(companies[firstIndex].id);
      const secondPrepared = prepared.get(companies[secondIndex].id);
      if (!firstPrepared || !secondPrepared) {
        continue;
      }
      evidence.push(...comparePair(firstPrepared, secondPrepared));
    }
  }

  const companyById = new Map(companies.map((company) => [company.id, company]));
  for (const item of analyzeMultiHopEquityPaths(companies)) {
    const left = companyById.get(item.companyIds[0]);
    const right = companyById.get(item.companyIds[1]);
    if (!left || !right) {
      continue;
    }
    if (
      evidence.some(
        (existing) =>
          existing.kind === "equityPath" &&
          existing.companyIds.includes(left.id) &&
          existing.companyIds.includes(right.id),
      )
    ) {
      continue;
    }
    evidence.push(
      makeEvidence({
        companies: [left, right],
        kind: item.draft.kind,
        strength: item.draft.strength,
        riskLevel: item.draft.riskLevel,
        fieldLabel: item.draft.fieldLabel,
        matchedValue: item.draft.matchedValue,
        originalValues: item.draft.originalValues,
        normalizedValues: item.draft.normalizedValues,
        description: item.draft.description,
        ruleId: item.draft.ruleId,
        riskPriority: item.draft.riskPriority,
        factKey: item.draft.factKey,
        identityStatus: item.draft.identityStatus,
        evidenceConfidence: item.draft.evidenceConfidence,
        relationType: item.draft.relationType,
        effectivePeriod: item.draft.effectivePeriod,
        asOfPurchaseStatus: item.draft.asOfPurchaseStatus,
        originalText: item.draft.originalText,
        sourceRefs: item.draft.sourceRefs,
      }),
    );
  }

  const sourceRefsWithVerification = evidence.map((item) => ({
    ...item,
    crossSourceVerified: (item.sourceRefs ?? []).some((ref) => ref.source === "cicpa") &&
      (item.sourceRefs ?? []).some((ref) => ref.source !== "cicpa"),
  }));
  const rebuilt = buildComparisonConclusion(companies, sourceRefsWithVerification);

  return {
    id: `comparison-${comparedAt}`,
    comparedAt,
    companies,
    companyIds: companies.map((company) => company.id),
    riskLevel: rebuilt.riskLevel,
    conclusion: rebuilt.conclusion,
    summary: rebuilt.summary,
    evidence: sourceRefsWithVerification,
    warnings: rebuilt.warnings,
    pairAssessments: buildPairAssessments(companies, sourceRefsWithVerification),
  };
}

function prepareCompany(company: CompanyCapture): PreparedCompany {
  const phones = normalizePhoneList(company.phones);
  const phoneTails = phones.map((phone) => getPhoneTail(phone));
  const originalEmails = collectOriginalEmails(company);
  const normalizedEmails = Array.from(new Set(originalEmails.map(normalizeEmail).filter(Boolean)));
  const people = collectPeople(company);
  const addressTokens = normalizeAddressTokens(company.address);
  return {
    company,
    legalNormalized: normalizePersonName(company.legalRepresentative),
    phones,
    phoneTails,
    originalEmails,
    normalizedEmails,
    people,
    addressTokens,
    roleIntervals: buildRoleIntervals(company),
  };
}

function formatStatusAttentionDescription(company: CompanyCapture): string {
  const attention = company.statusAttention;
  const companyName = getCompanyDisplayName(company);
  if (!attention) {
    return "";
  }

  if (attention.kind === "cancellation" && attention.date) {
    return `${companyName}已于${formatChineseDate(attention.date)}注销`;
  }

  if (attention.date) {
    return `${companyName}存在${attention.label}状态，日期：${formatChineseDate(attention.date)}`;
  }

  return `${companyName}存在${attention.label}状态`;
}

function formatChineseDate(value: string): string {
  const matched = value.match(/^(\d{4})[-.年](\d{1,2})[-.月](\d{1,2})日?$/);
  if (!matched) {
    return value;
  }

  const [, year, month, day] = matched;
  return `${year}年${month.padStart(2, "0")}月${day.padStart(2, "0")}日`;
}

function comparePair(first: PreparedCompany, second: PreparedCompany): EvidenceItem[] {
  const evidence: EvidenceItem[] = [];
  const firstLegal = first.legalNormalized;
  const secondLegal = second.legalNormalized;
  const legalMatches = firstLegal && firstLegal === secondLegal;

  if (legalMatches) {
    evidence.push(
      makeEvidence({
        kind: "legalRepresentative",
        strength: "strong",
        riskLevel: "high",
        companies: [first.company, second.company],
        fieldLabel: "法定代表人",
        matchedValue: first.company.legalRepresentative ?? "",
        originalValues: [first.company.legalRepresentative ?? "", second.company.legalRepresentative ?? ""],
        normalizedValues: [firstLegal],
        description: "两家企业法定代表人一致",
      }),
    );
  }

  evidence.push(...comparePhones(first, second));
  evidence.push(...compareEmails(first, second));
  const peopleEvidence = comparePeople(first, second, legalMatches ? firstLegal : "");
  evidence.push(...peopleEvidence);
  const currentMatchedKeys = new Set<string>();
  if (legalMatches && first.company.legalRepresentative) {
    currentMatchedKeys.add(normalizePersonName(first.company.legalRepresentative));
  }
  for (const item of peopleEvidence) {
    currentMatchedKeys.add(normalizePersonName(item.matchedValue));
  }
  evidence.push(...compareHistoricalRoles(first, second, currentMatchedKeys));
  evidence.push(...compareAddresses(first, second));
  for (const draft of [
    ...analyzeEquityAndControl(first.company, second.company),
    ...analyzePublicEvents(first.company, second.company),
    ...(analyzeSharedWebsite(first.company, second.company)
      ? [analyzeSharedWebsite(first.company, second.company)!]
      : []),
    ...analyzeHistoricalAddresses(first.company, second.company),
    ...(analyzeBusinessScope(first.company, second.company) ? [analyzeBusinessScope(first.company, second.company)!] : []),
    ...(analyzeCommonPersonnelTeam(first.company, second.company)
      ? [analyzeCommonPersonnelTeam(first.company, second.company)!]
      : []),
  ]) {
    evidence.push(
      makeEvidence({
        companies: [first.company, second.company],
        kind: draft.kind,
        strength: draft.strength,
        riskLevel: draft.riskLevel,
        fieldLabel: draft.fieldLabel,
        matchedValue: draft.matchedValue,
        originalValues: draft.originalValues,
        normalizedValues: draft.normalizedValues,
        description: draft.description,
        ruleId: draft.ruleId,
        riskPriority: draft.riskPriority,
        identityStatus: draft.identityStatus,
        evidenceConfidence: draft.evidenceConfidence,
        relationType: draft.relationType,
        effectivePeriod: draft.effectivePeriod,
        asOfPurchaseStatus: draft.asOfPurchaseStatus,
        originalText: draft.originalText,
        sourceRefs: draft.sourceRefs,
      }),
    );
  }

  applyLifecycleSuccessionContext(first.company, second.company, evidence);

  return evidence;
}

function applyLifecycleSuccessionContext(
  first: CompanyCapture,
  second: CompanyCapture,
  evidence: EvidenceItem[],
): void {
  const succession = describeLifecycleSuccession(first, second);
  if (!succession) {
    return;
  }
  const { ended, created, cancellationDate, establishmentDate } = succession;
  const endedName = getCompanyDisplayName(ended);
  const createdName = getCompanyDisplayName(created);
  const lifecycle = `${endedName}已于${cancellationDate}注销，${createdName}成立于${establishmentDate}，两主体存续期不重叠`;
  const successionNote =
    "注销主体留存信息与新设主体重合，可能存在业务/人员承接线索，需核实，不认定实际承接、同一控制或串标";
  const relatedKinds = new Set<EvidenceKind>([
    "legalRepresentative",
    "samePersonName",
    "exactPhone",
    "phoneTail",
    "exactEmail",
    "emailDomain",
    "commonController",
    "commonBeneficialOwner",
    "commonControl",
    "commonPartner",
    "commonCorporateShareholder",
  ]);
  for (const item of evidence) {
    if (!relatedKinds.has(item.kind)) {
      continue;
    }
    if (item.kind === "legalRepresentative") {
      item.description = `注销主体${endedName}注销前留存的法定代表人姓名${item.matchedValue}与新设主体${createdName}页面登记法定代表人一致；${lifecycle}，不构成同期任职；${successionNote}`;
    } else if (item.kind === "samePersonName") {
      item.description = `注销主体${endedName}注销前留存的人员/股东信息与新设主体${createdName}出现相同姓名${item.matchedValue}；${lifecycle}，不构成同期任职；${successionNote}`;
    } else if (item.kind === "exactPhone" || item.kind === "phoneTail") {
      item.description = `注销主体${endedName}注销前留存联系电话与新设主体${createdName}联系电话重合（${item.matchedValue}）；${lifecycle}，不能视为采购日或当前仍有效的共用联系电话；${successionNote}`;
    } else if (item.kind === "exactEmail" || item.kind === "emailDomain") {
      item.description = `注销主体${endedName}注销前留存邮箱信息与新设主体${createdName}邮箱信息重合（${item.matchedValue}）；${lifecycle}，不能视为当前仍有效的共用邮箱；${successionNote}`;
    } else {
      item.description = `${item.description}；${lifecycle}，注销主体留存控制/受益信息与新设主体重合，不构成同期共同控制；${successionNote}`;
    }
  }

  const existingH07 = new Set(
    evidence.filter((item) => item.ruleId === "H07").map((item) => normalizePersonName(item.matchedValue)),
  );
  for (const [personKey, displayName] of sharedLifecycleNames(ended, created)) {
    if (existingH07.has(personKey)) {
      continue;
    }
    existingH07.add(personKey);
    evidence.push(
      makeEvidence({
        kind: "historicalSequential",
        strength: "suspicious",
        riskLevel: "low",
        companies: [first, second],
        fieldLabel: "注销后新设承接线索（待核实）",
        matchedValue: displayName,
        originalValues: [`${endedName}（注销前留存）`, `${createdName}（新设后登记）`],
        normalizedValues: [personKey],
        description: `注销主体${endedName}留存信息与新设主体${createdName}重合：出现相同人员/受益所有人/关联主体名称「${displayName}」；${lifecycle}，不构成同期任职或共同控制。可能存在业务/人员承接线索，需核实，不认定实际承接、同一控制或串标`,
        ruleId: "H07",
        riskPriority: "M",
        evidenceConfidence: "low",
        relationType: "post_cancellation_succession_clue",
        asOfPurchaseStatus: "unknown",
        originalText: `${endedName}（注销前留存） / ${createdName}（新设）: ${displayName}`,
      }),
    );
  }
}

function describeLifecycleSuccession(
  first: CompanyCapture,
  second: CompanyCapture,
):
  | { ended: CompanyCapture; created: CompanyCapture; cancellationDate: string; establishmentDate: string }
  | null {
  for (const pair of [
    { ended: first, created: second },
    { ended: second, created: first },
  ]) {
    const attention = pair.ended.statusAttention;
    if (
      attention?.kind === "cancellation" &&
      attention.date &&
      pair.created.establishmentDate &&
      pair.created.establishmentDate > attention.date
    ) {
      return {
        ended: pair.ended,
        created: pair.created,
        cancellationDate: attention.date,
        establishmentDate: pair.created.establishmentDate,
      };
    }
  }
  return null;
}

function sharedLifecycleNames(
  ended: CompanyCapture,
  created: CompanyCapture,
): Array<[string, string]> {
  const collect = (company: CompanyCapture): Map<string, string> => {
    const map = new Map<string, string>();
    const add = (name: string | null | undefined): void => {
      const raw = (name ?? "").trim();
      const key = normalizePersonName(raw);
      if (key && raw && !map.has(key)) {
        map.set(key, raw);
      }
    };
    add(company.legalRepresentative);
    for (const person of company.executives ?? []) add(person.name);
    for (const name of company.shareholders ?? []) add(name);
    for (const controller of company.actualControllers ?? []) add(controller.name);
    for (const owner of company.beneficialOwners ?? []) add(owner.name);
    for (const owner of company.beneficialShareholders ?? []) add(owner.name);
    for (const partner of company.partners ?? []) add(partner.name);
    for (const branch of company.branches ?? []) add(branch.manager);
    return map;
  };
  const endedNames = collect(ended);
  const createdNames = collect(created);
  return Array.from(endedNames.entries())
    .filter(([key]) => createdNames.has(key))
    .map(([key, display]) => [key, display] as [string, string]);
}

interface RoleOverlapResult {
  kind: "none" | "definite" | "possible";
  start: string | null;
  end: string | null;
}

function compareHistoricalRoles(first: PreparedCompany, second: PreparedCompany, currentMatchedKeys: Set<string>): EvidenceItem[] {
  const evidence: EvidenceItem[] = [];
  const firstByPerson = groupRoleIntervals(first.roleIntervals);
  const secondByPerson = groupRoleIntervals(second.roleIntervals);

  for (const [personKey, firstIntervals] of firstByPerson) {
    if (currentMatchedKeys.has(personKey)) {
      continue;
    }
    const secondIntervals = secondByPerson.get(personKey);
    if (!secondIntervals) {
      continue;
    }

    const definitePairs: Array<{ first: RoleInterval; second: RoleInterval; start: string | null; end: string | null }> = [];
    const possiblePairs: Array<{ first: RoleInterval; second: RoleInterval; start: string | null; end: string | null }> = [];
    for (const left of firstIntervals) {
      for (const right of secondIntervals) {
        const overlap = evaluateRoleOverlap(left, right);
        if (overlap.kind === "definite") {
          definitePairs.push({ first: left, second: right, ...overlap });
        } else if (overlap.kind === "possible") {
          possiblePairs.push({ first: left, second: right, ...overlap });
        }
      }
    }

    const isDefinite = definitePairs.length > 0;
    const chosen = isDefinite ? definitePairs : possiblePairs;
    if (chosen.length === 0) {
      const firstSummary = uniqueRoleIntervals(firstIntervals).map(formatRoleInterval).join("；");
      const secondSummary = uniqueRoleIntervals(secondIntervals).map(formatRoleInterval).join("；");
      const name = firstIntervals[0]?.name ?? secondIntervals[0]?.name ?? personKey;
      const successor = describeSuccessorContext(first.company, second.company);
      evidence.push(
        makeEvidence({
          kind: "historicalSequential",
          strength: "suspicious",
          riskLevel: "low",
          companies: [first.company, second.company],
          fieldLabel: "历史非同期任职/持股",
          matchedValue: name,
          originalValues: [firstSummary, secondSummary],
          normalizedValues: [personKey],
          description: `${name}曾先后在${getCompanyDisplayName(first.company)}（${firstSummary}）与${getCompanyDisplayName(second.company)}（${secondSummary}）任职/持股，公示任职期间不重叠；如采购发生在历史期间请结合业务发生时点核实${successor.hint}`,
          ruleId: successor.ruleId,
          riskPriority: successor.ruleId ? "M" : undefined,
          effectivePeriod: null,
          asOfPurchaseStatus: "unknown",
        }),
      );
      continue;
    }

    const involvedFirst = uniqueRoleIntervals(chosen.map((pair) => pair.first));
    const involvedSecond = uniqueRoleIntervals(chosen.map((pair) => pair.second));
    const firstSummary = involvedFirst.map(formatRoleInterval).join("；");
    const secondSummary = involvedSecond.map(formatRoleInterval).join("；");
    const ranges = Array.from(
      new Set(chosen.map((pair) => `${pair.start ?? "起始未公示"} 至 ${pair.end ?? "至今"}`)),
    );
    const name = involvedFirst[0]?.name ?? involvedSecond[0]?.name ?? personKey;
    const base = `${name}在${getCompanyDisplayName(first.company)}任${firstSummary}，在${getCompanyDisplayName(second.company)}任${secondSummary}`;
    const description = isDefinite
      ? `${base}；重叠期：${ranges.join("、")}（以公示变更日期为界）`
      : `${base}；任职起始日期未公示，可能重叠区间：${ranges.join("、")}，建议核实同期任职情况`;
    const effectivePeriod = isDefinite
      ? { start: chosen[0].start, end: chosen[0].end }
      : { start: null, end: chosen[0].end };

    evidence.push(
      makeEvidence({
        kind: isDefinite ? "historicalOverlap" : "historicalOverlapPossible",
        strength: isDefinite ? "strong" : "suspicious",
        riskLevel: isDefinite ? "high" : "low",
        companies: [first.company, second.company],
        fieldLabel: isDefinite ? "历史同期任职" : "历史任职待核实",
        matchedValue: name,
        originalValues: [firstSummary, secondSummary],
        normalizedValues: [personKey],
        description,
        effectivePeriod,
        asOfPurchaseStatus: "unknown",
      }),
    );
  }

  return evidence;
}

function describeSuccessorContext(first: CompanyCapture, second: CompanyCapture): { hint: string; ruleId?: string } {
  const pairs: Array<{ ended: CompanyCapture; created: CompanyCapture }> = [
    { ended: first, created: second },
    { ended: second, created: first },
  ];
  for (const pair of pairs) {
    const attention = pair.ended.statusAttention;
    if (
      attention &&
      (attention.kind === "cancellation" || attention.kind === "revocation") &&
      attention.date &&
      pair.created.establishmentDate &&
      pair.created.establishmentDate > attention.date
    ) {
      return {
        hint: `；${getCompanyDisplayName(pair.ended)}已于${attention.date}${attention.label}，${getCompanyDisplayName(pair.created)}成立于${pair.created.establishmentDate}，存在原企业退出后新设主体/人员承接线索，需核实`,
        ruleId: "H07",
      };
    }
  }
  return { hint: "" };
}

function groupRoleIntervals(intervals: RoleInterval[]): Map<string, RoleInterval[]> {
  const grouped = new Map<string, RoleInterval[]>();
  for (const interval of intervals) {
    const existing = grouped.get(interval.personKey);
    if (existing) {
      existing.push(interval);
    } else {
      grouped.set(interval.personKey, [interval]);
    }
  }
  return grouped;
}

function uniqueRoleIntervals(intervals: RoleInterval[]): RoleInterval[] {
  const seen = new Set<string>();
  const results: RoleInterval[] = [];
  for (const interval of intervals) {
    const key = `${interval.personKey}|${interval.roleLabel}|${interval.startDate ?? ""}|${interval.endDate ?? ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push(interval);
    }
  }
  return results;
}

function evaluateRoleOverlap(left: RoleInterval, right: RoleInterval): RoleOverlapResult {
  let minEnd: string | null;
  if (left.endDate === null) {
    minEnd = right.endDate;
  } else if (right.endDate === null) {
    minEnd = left.endDate;
  } else {
    minEnd = left.endDate <= right.endDate ? left.endDate : right.endDate;
  }

  let knownLower: string | null;
  if (left.startDate !== null && right.startDate !== null) {
    knownLower = left.startDate >= right.startDate ? left.startDate : right.startDate;
  } else {
    knownLower = left.startDate ?? right.startDate;
  }

  if (knownLower !== null && minEnd !== null && knownLower >= minEnd) {
    return { kind: "none", start: knownLower, end: minEnd };
  }
  if (left.startDate !== null && right.startDate !== null) {
    return { kind: "definite", start: knownLower, end: minEnd };
  }
  return { kind: "possible", start: knownLower, end: minEnd };
}

function comparePhones(first: PreparedCompany, second: PreparedCompany): EvidenceItem[] {
  const evidence: EvidenceItem[] = [];
  const exactMatches = first.phones.filter((phone) => second.phones.includes(phone));

  for (const phone of exactMatches) {
    evidence.push(
      makeEvidence({
        kind: "exactPhone",
        strength: "strong",
        riskLevel: "high",
        companies: [first.company, second.company],
        fieldLabel: "联系电话",
        matchedValue: phone,
        originalValues: [first.company.phones.join("、"), second.company.phones.join("、")],
        normalizedValues: [phone],
        description: "两家企业存在完全一致的联系电话",
      }),
    );
  }

  const seenTails = new Set<string>();
  for (let i = 0; i < first.phones.length; i += 1) {
    const firstPhone = first.phones[i];
    const firstTail = first.phoneTails[i];
    if (!firstTail) {
      continue;
    }
    for (let j = 0; j < second.phones.length; j += 1) {
      const secondPhone = second.phones[j];
      const secondTail = second.phoneTails[j];
      if (firstPhone === secondPhone || secondTail !== firstTail || seenTails.has(firstTail)) {
        continue;
      }

      seenTails.add(firstTail);
      evidence.push(
        makeEvidence({
          kind: "phoneTail",
          strength: "suspicious",
          riskLevel: "low",
          companies: [first.company, second.company],
          fieldLabel: "电话尾号",
          matchedValue: firstTail,
          originalValues: [firstPhone, secondPhone],
          normalizedValues: [firstTail],
          description: "两家企业联系电话尾号一致，需要结合完整号码核实",
        }),
      );
    }
  }

  return evidence;
}

function compareEmails(first: PreparedCompany, second: PreparedCompany): EvidenceItem[] {
  const evidence: EvidenceItem[] = [];
  const exactMatches = first.normalizedEmails.filter((email) => second.normalizedEmails.includes(email));

  for (const email of exactMatches) {
    evidence.push(
      makeEvidence({
        kind: "exactEmail",
        strength: "strong",
        riskLevel: "high",
        companies: [first.company, second.company],
        fieldLabel: "电子邮箱",
        matchedValue: email,
        originalValues: [first.originalEmails.join("、"), second.originalEmails.join("、")],
        normalizedValues: [email],
        description: "两家企业邮箱完全一致",
      }),
    );
  }

  const firstDomains = Array.from(new Set(first.normalizedEmails.map(emailDomain).filter(Boolean)));
  for (const domain of firstDomains) {
    if (isPublicEmailDomain(domain)) {
      continue;
    }
    const hasDifferentMailboxes = first.normalizedEmails.some(
      (left) =>
        emailDomain(left) === domain &&
        second.normalizedEmails.some((right) => emailDomain(right) === domain && right !== left),
    );
    if (!hasDifferentMailboxes) {
      continue;
    }

    evidence.push(
      makeEvidence({
        kind: "emailDomain",
        strength: "suspicious",
        riskLevel: "low",
        companies: [first.company, second.company],
        fieldLabel: "邮箱域名",
        matchedValue: domain,
        originalValues: [first.originalEmails.join("、"), second.originalEmails.join("、")],
        normalizedValues: [domain],
        description: `两家企业存在相同邮箱域名（${domain}），但具体邮箱不同，需结合业务核实`,
      }),
    );
  }

  return evidence;
}

function emailDomain(email: string): string {
  return email.split("@")[1] ?? "";
}

function isPublicEmailDomain(domain: string): boolean {
  const normalized = domain.toLowerCase();
  return Array.from(PUBLIC_EMAIL_DOMAINS).some(
    (publicDomain) => normalized === publicDomain || normalized.endsWith(`.${publicDomain}`),
  );
}

function comparePeople(first: PreparedCompany, second: PreparedCompany, alreadyMatchedLegalName: string): EvidenceItem[] {
  const evidence: EvidenceItem[] = [];
  const matched = new Set<string>();

  for (const firstPerson of first.people) {
    for (const secondPerson of second.people) {
      if (
        !firstPerson.normalized ||
        firstPerson.normalized !== secondPerson.normalized ||
        firstPerson.normalized === alreadyMatchedLegalName ||
        matched.has(firstPerson.normalized) ||
        (!firstPerson.fromAssociatedPerson && !secondPerson.fromAssociatedPerson)
      ) {
        continue;
      }

      matched.add(firstPerson.normalized);
      evidence.push(
        makeEvidence({
          kind: "samePersonName",
          strength: "strong",
          riskLevel: "high",
          companies: [first.company, second.company],
          fieldLabel: "人员/股东",
          matchedValue: firstPerson.original,
          originalValues: [formatPersonOriginalValue(firstPerson), formatPersonOriginalValue(secondPerson)],
          normalizedValues: [firstPerson.normalized],
          description: formatPersonMatchDescription(first.company, firstPerson, second.company, secondPerson),
        }),
      );
    }
  }

  return evidence;
}

function compareAddresses(first: PreparedCompany, second: PreparedCompany): EvidenceItem[] {
  const exactDraft = analyzeCurrentAddressDraft(first.company, second.company);
  if (exactDraft) {
    return [
      makeEvidence({
        companies: [first.company, second.company],
        kind: exactDraft.kind,
        strength: exactDraft.strength,
        riskLevel: exactDraft.riskLevel,
        fieldLabel: exactDraft.fieldLabel,
        matchedValue: exactDraft.matchedValue,
        originalValues: exactDraft.originalValues,
        normalizedValues: exactDraft.normalizedValues,
        description: exactDraft.description,
        ruleId: exactDraft.ruleId,
        riskPriority: exactDraft.riskPriority,
        identityStatus: exactDraft.identityStatus,
        evidenceConfidence: exactDraft.evidenceConfidence,
        relationType: exactDraft.relationType,
        effectivePeriod: exactDraft.effectivePeriod,
        asOfPurchaseStatus: exactDraft.asOfPurchaseStatus,
        originalText: exactDraft.originalText,
        sourceRefs: exactDraft.sourceRefs,
      }),
    ];
  }

  const addressMatch = compareAddressParts(parseAddress(first.company.address), parseAddress(second.company.address));
  const sharedTokens = first.addressTokens.filter((token) => second.addressTokens.includes(token));
  const strongEnoughTokens = sharedTokens.length >= 2;
  if (!strongEnoughTokens && addressMatch.level === "none") {
    return [];
  }

  return [
    makeEvidence({
      kind: "addressSimilarity",
      strength: "suspicious",
      riskLevel: "low",
      companies: [first.company, second.company],
      fieldLabel: "注册地址",
      matchedValue: strongEnoughTokens ? sharedTokens.join("、") : addressMatch.reason,
      originalValues: [first.company.address ?? "", second.company.address ?? ""],
      normalizedValues: strongEnoughTokens ? sharedTokens : [addressMatch.reason],
      description: strongEnoughTokens
        ? `两家企业注册地址存在多个相同关键地址片段${addressMatch.level !== "none" ? `（${addressMatch.reason}）` : ""}`
        : `注册地址层级相似：${addressMatch.reason}`,
    }),
  ];
}

function collectPeople(company: CompanyCapture): ComparablePerson[] {
  const people: ComparablePerson[] = [];
  if (company.legalRepresentative) {
    people.push({
      normalized: normalizePersonName(company.legalRepresentative),
      original: company.legalRepresentative,
      role: "法定代表人",
      fromAssociatedPerson: false,
    });
  }

  for (const executive of company.executives) {
    people.push({
      normalized: normalizePersonName(executive.name),
      original: executive.name,
      role: executive.role || "高级职员",
      fromAssociatedPerson: true,
    });
  }

  for (const shareholder of company.shareholders ?? []) {
    if (looksLikeOrganization(shareholder)) {
      continue;
    }
    people.push({
      normalized: normalizePersonName(shareholder),
      original: shareholder,
      role: "股东",
      fromAssociatedPerson: true,
    });
  }

  const addExtraPerson = (name: string | null | undefined, role: string): void => {
    const cleaned = (name ?? "").trim();
    if (!cleaned || looksLikeOrganization(cleaned)) {
      return;
    }
    people.push({
      normalized: normalizePersonName(cleaned),
      original: cleaned,
      role,
      fromAssociatedPerson: true,
    });
  };
  for (const controller of company.actualControllers ?? []) {
    addExtraPerson(controller.name, `实际控制人（${controller.sourceSection}）`);
  }
  for (const owner of company.beneficialOwners ?? []) {
    addExtraPerson(owner.name, "受益所有人");
  }
  for (const owner of company.beneficialShareholders ?? []) {
    addExtraPerson(owner.name, "受益股东");
  }
  for (const branch of company.branches ?? []) {
    addExtraPerson(branch.manager, "分支机构负责人");
  }
  for (const partner of company.partners ?? []) {
    addExtraPerson(partner.name, partner.role || "合伙人");
  }

  return people;
}

function looksLikeOrganization(name: string): boolean {
  return /(公司|企业|合伙|事务所|中心|集团|基金|银行|研究院|协会|合作社|厂|店)$/.test(name.replace(/\s+/g, ""));
}

function formatPersonMatchDescription(
  firstCompany: CompanyCapture,
  firstPerson: ComparablePerson,
  secondCompany: CompanyCapture,
  secondPerson: ComparablePerson,
): string {
  return `${getCompanyDisplayName(firstCompany)}（${firstPerson.role}）与${getCompanyDisplayName(secondCompany)}（${secondPerson.role}）姓名一致：${firstPerson.original}`;
}

function formatPersonOriginalValue(person: ComparablePerson): string {
  return `${person.original}（${person.role}）`;
}

function collectOriginalEmails(company: CompanyCapture): string[] {
  const values = [...(company.emails ?? []), company.email ?? ""].filter(Boolean);
  return Array.from(new Set(values));
}

function makeEvidence(input: {
  kind: EvidenceKind;
  strength: EvidenceItem["strength"];
  riskLevel: RiskLevel;
  companies: CompanyCapture[];
  fieldLabel: string;
  matchedValue: string;
  originalValues: string[];
  normalizedValues: string[];
  description: string;
  ruleId?: string;
  riskPriority?: "H" | "M" | "L" | "info" | "dedup";
  factKey?: string;
  identityStatus?: string;
  evidenceConfidence?: "exact" | "high" | "medium" | "low";
  relationType?: string;
  effectivePeriod?: { start: string | null; end: string | null } | null;
  asOfPurchaseStatus?: "valid" | "possible" | "sequential" | "current_only" | "unknown";
  originalText?: string;
  sourceRefs?: EvidenceSourceRef[];
}): EvidenceItem {
  const ruleId = input.ruleId ?? DEFAULT_RULE_IDS[input.kind];
  const riskPriority =
    input.riskPriority ?? (input.strength === "strong" ? "H" : input.strength === "suspicious" ? "M" : "info");
  const identityStatus =
    input.identityStatus ??
    (input.kind === "samePersonName" || input.kind === "legalRepresentative" || input.kind === "historicalOverlap"
      ? "name_exact"
      : "field_exact_or_similar");
  return {
    id: `${input.kind}-${input.companies.map((company) => company.id).join("-")}-${input.normalizedValues.join("-")}`,
    kind: input.kind,
    strength: input.strength,
    riskLevel: input.riskLevel,
    companyIds: input.companies.map((company) => company.id),
    companyNames: input.companies.map((company) => company.companyName),
    fieldLabel: input.fieldLabel,
    matchedValue: input.matchedValue,
    originalValues: input.originalValues,
    normalizedValues: input.normalizedValues,
    description: input.description,
    ruleId,
    ruleVersion: "2.0",
    factKey: input.factKey,
    identityStatus,
    evidenceConfidence: input.evidenceConfidence ?? (input.strength === "strong" ? "high" : "medium"),
    relationType: input.relationType ?? input.kind,
    effectivePeriod: input.effectivePeriod ?? null,
    asOfPurchaseStatus: input.asOfPurchaseStatus ?? "current_only",
    sourceRefs: input.sourceRefs ?? buildDefaultSourceRefs(input.companies, input.kind, input.fieldLabel, input.originalText),
    crossSourceVerified: hasMultipleSources(input.sourceRefs ?? []),
    originalText: input.originalText ?? input.originalValues.join("；"),
    riskPriority,
    reviewStatus: "unreviewed",
  };
}

function buildDefaultSourceRefs(
  companies: CompanyCapture[],
  kind: EvidenceKind,
  fieldLabel: string,
  originalText: string | undefined,
): EvidenceSourceRef[] {
  const refs: EvidenceSourceRef[] = [];
  for (const company of companies) {
    const snapshots = company.sourceSnapshots
      ? (Object.entries(company.sourceSnapshots) as Array<[string, CompanyCapture]>).filter(([, snapshot]) => Boolean(snapshot))
      : [[getCaptureSource(company), company] as [string, CompanyCapture]];
    const matched = snapshots.filter(([, snapshot]) => sourceSupportsKind(snapshot, kind));
    const selected = matched.length > 0 ? matched : [[getCaptureSource(company), company] as [string, CompanyCapture]];
    for (const [source, snapshot] of selected) {
      refs.push({
        companyId: company.id,
        url: snapshot.sourceUrl,
        section: fieldLabel,
        module: fieldLabel,
        capturedAt: snapshot.capturedAt,
        rawText: originalText,
        source: source === "cicpa" ? "cicpa" : "riskbird",
      });
    }
  }
  return refs;
}

function hasMultipleSources(refs: EvidenceSourceRef[]): boolean {
  return new Set(refs.map((ref) => ref.source ?? "riskbird")).size > 1;
}

function sourceSupportsKind(company: CompanyCapture, kind: EvidenceKind): boolean {
  switch (kind) {
    case "legalRepresentative":
      return Boolean(company.legalRepresentative);
    case "samePersonName":
      return Boolean(
        company.legalRepresentative ||
          company.executives.length ||
          company.shareholders.length ||
          company.actualControllers?.length ||
          company.beneficialOwners?.length ||
          company.branches?.length ||
          company.partners?.length,
      );
    case "exactPhone":
    case "phoneTail":
      return company.phones.length > 0;
    case "exactEmail":
    case "emailDomain":
      return Boolean(company.email) || company.emails.length > 0;
    case "addressExact":
    case "addressHierarchy":
    case "addressSimilarity":
    case "historicalAddress":
      return Boolean(company.address) || Boolean(company.addressRecords?.length);
    case "historicalOverlap":
    case "historicalOverlapPossible":
    case "historicalSequential":
      return Boolean(company.personnelChanges.length || company.changeRecords.length);
    case "commonController":
      return Boolean(company.actualControllers?.length);
    case "commonBeneficialOwner":
      return Boolean(company.beneficialOwners?.length);
    case "commonInvestment":
    case "equityDirect":
    case "equityPath":
      return Boolean(company.outboundInvestments?.length || company.shareholderDetails?.length);
    case "branchRelation":
      return Boolean(company.branches?.length);
    case "commonPartner":
      return Boolean(company.partners?.length);
    case "commonBidding":
      return Boolean(company.biddingRecords?.length);
    case "commonLicense":
      return Boolean(company.administrativeLicenses?.length || company.qualificationCertificates?.length);
    case "commonBusinessScope":
      return Boolean(company.businessScope);
    case "commonPersonnelTeam":
      return company.executives.length > 0;
    case "commonRecruitment":
      return Boolean(company.recruitmentRecords?.length);
    case "commonWebsite":
      return Boolean(company.website) || Boolean(company.websiteRecords?.length);
    default:
      return true;
  }
}

const DEFAULT_RULE_IDS: Partial<Record<EvidenceKind, string>> = {
  legalRepresentative: "P01",
  samePersonName: "P02",
  exactPhone: "C01",
  phoneTail: "C02",
  exactEmail: "C04",
  emailDomain: "C05",
  addressExact: "A01",
  addressSimilarity: "A03",
  addressHierarchy: "A03",
  historicalAddress: "A04",
  historicalOverlap: "H01",
  historicalOverlapPossible: "H02",
  historicalSequential: "H03",
  equityDirect: "E01",
  commonCorporateShareholder: "E03",
  commonControl: "E04",
  commonController: "E06",
  commonBeneficialOwner: "E07",
  branchRelation: "E08",
  commonInvestment: "E10",
  commonPartner: "E11",
  commonBidding: "B01",
  commonLicense: "B06",
  statusAttention: "R01",
};
