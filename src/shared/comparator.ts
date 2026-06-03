import { buildComparisonConclusion } from "./conclusion";
import {
  getPhoneTail,
  normalizeAddressTokens,
  normalizeEmail,
  normalizePersonName,
  normalizePhoneList,
} from "./normalize";
import type { CompanyCapture, ComparisonResult, EvidenceItem, EvidenceKind, EvidenceStrength, RiskLevel } from "./types";

interface ComparablePerson {
  normalized: string;
  original: string;
  role: string;
  fromAssociatedPerson: boolean;
}

export function compareCompanies(companies: CompanyCapture[], comparedAt = Date.now()): ComparisonResult {
  const evidence: EvidenceItem[] = [];

  for (const company of companies) {
    if (company.statusAttention) {
      const description = formatStatusAttentionDescription(company);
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
          description,
        }),
      );
    } else if (company.abnormalDate) {
      evidence.push(
        makeEvidence({
          kind: "abnormalDate",
          strength: "statusAttention",
          riskLevel: "high",
          companies: [company],
          fieldLabel: "经营异常",
          matchedValue: company.abnormalDate,
          originalValues: [company.abnormalDate],
          normalizedValues: [company.abnormalDate],
          description: `${company.companyName}存在经营异常日期：${company.abnormalDate}`,
        }),
      );
    }
  }

  for (let firstIndex = 0; firstIndex < companies.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < companies.length; secondIndex += 1) {
      evidence.push(...comparePair(companies[firstIndex], companies[secondIndex]));
    }
  }

  const builtConclusion = buildComparisonConclusion(companies, evidence);

  return {
    id: `comparison-${comparedAt}`,
    comparedAt,
    companies,
    companyIds: companies.map((company) => company.id),
    riskLevel: builtConclusion.riskLevel,
    conclusion: builtConclusion.conclusion,
    summary: builtConclusion.summary,
    strongHits: evidence.filter((item) => item.strength === "strong"),
    suspiciousHits: evidence.filter((item) => item.strength === "suspicious"),
    statusAttentionHits: evidence.filter((item) => item.strength === "statusAttention"),
    evidence,
    warnings: builtConclusion.warnings,
  };
}

function formatStatusAttentionDescription(company: CompanyCapture): string {
  const attention = company.statusAttention;
  const companyName = company.shortName || company.companyName;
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

function comparePair(first: CompanyCapture, second: CompanyCapture): EvidenceItem[] {
  const evidence: EvidenceItem[] = [];
  const firstLegal = normalizePersonName(first.legalRepresentative);
  const secondLegal = normalizePersonName(second.legalRepresentative);

  if (firstLegal && firstLegal === secondLegal) {
    evidence.push(
      makePairEvidence("legalRepresentative", "strong", "high", [first, second], "法定代表人", first.legalRepresentative ?? "", [
        first.legalRepresentative ?? "",
        second.legalRepresentative ?? "",
      ], [firstLegal], "两家企业法定代表人一致"),
    );
  }

  evidence.push(...comparePhones(first, second));
  evidence.push(...compareEmails(first, second));
  evidence.push(...comparePeople(first, second, firstLegal === secondLegal ? firstLegal : ""));
  evidence.push(...compareAddresses(first, second));

  return evidence;
}

function comparePhones(first: CompanyCapture, second: CompanyCapture): EvidenceItem[] {
  const evidence: EvidenceItem[] = [];
  const firstPhones = normalizePhoneList(first.phones);
  const secondPhones = normalizePhoneList(second.phones);
  const exactMatches = firstPhones.filter((phone) => secondPhones.includes(phone));

  for (const phone of exactMatches) {
    evidence.push(
      makePairEvidence(
        "exactPhone",
        "strong",
        "high",
        [first, second],
        "联系电话",
        phone,
        [first.phones.join("、"), second.phones.join("、")],
        [phone],
        "两家企业存在完全一致的联系电话",
      ),
    );
  }

  const seenTails = new Set<string>();
  for (const firstPhone of firstPhones) {
    for (const secondPhone of secondPhones) {
      const tail = getPhoneTail(firstPhone);
      if (firstPhone === secondPhone || !tail || tail !== getPhoneTail(secondPhone) || seenTails.has(tail)) {
        continue;
      }

      seenTails.add(tail);
      evidence.push(
        makePairEvidence(
          "phoneTail",
          "suspicious",
          "low",
          [first, second],
          "电话尾号",
          tail,
          [firstPhone, secondPhone],
          [tail],
          "两家企业联系电话尾号一致，需要结合完整号码核实",
        ),
      );
    }
  }

  return evidence;
}

function compareEmails(first: CompanyCapture, second: CompanyCapture): EvidenceItem[] {
  const evidence: EvidenceItem[] = [];
  const firstEmails = collectEmails(first);
  const secondEmails = collectEmails(second);
  const exactMatches = firstEmails.filter((email) => secondEmails.includes(email));

  for (const email of exactMatches) {
    evidence.push(
      makePairEvidence(
        "exactEmail",
        "strong",
        "high",
        [first, second],
        "电子邮箱",
        email,
        [collectOriginalEmails(first).join("、"), collectOriginalEmails(second).join("、")],
        [email],
        "两家企业邮箱完全一致",
      ),
    );
  }

  return evidence;
}

function comparePeople(first: CompanyCapture, second: CompanyCapture, alreadyMatchedLegalName: string): EvidenceItem[] {
  const firstPeople = collectPeople(first);
  const secondPeople = collectPeople(second);
  const evidence: EvidenceItem[] = [];
  const matched = new Set<string>();

  for (const firstPerson of firstPeople) {
    for (const secondPerson of secondPeople) {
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
      const description = formatPersonMatchDescription(first, firstPerson, second, secondPerson);
      evidence.push(
        makePairEvidence(
          "samePersonName",
          "strong",
          "high",
          [first, second],
          "人员/股东",
          firstPerson.original,
          [formatPersonOriginalValue(firstPerson), formatPersonOriginalValue(secondPerson)],
          [firstPerson.normalized],
          description,
        ),
      );
    }
  }

  return evidence;
}

function compareAddresses(first: CompanyCapture, second: CompanyCapture): EvidenceItem[] {
  const firstTokens = normalizeAddressTokens(first.address);
  const secondTokens = normalizeAddressTokens(second.address);
  const sharedTokens = firstTokens.filter((token) => secondTokens.includes(token));

  if (sharedTokens.length < 2) {
    return [];
  }

  return [
    makePairEvidence(
      "addressSimilarity",
      "suspicious",
      "low",
      [first, second],
      "注册地址",
      sharedTokens.join("、"),
      [first.address ?? "", second.address ?? ""],
      sharedTokens,
      "两家企业注册地址存在多个相同关键地址片段",
    ),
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
    people.push({
      normalized: normalizePersonName(shareholder),
      original: shareholder,
      role: "股东",
      fromAssociatedPerson: true,
    });
  }

  return people;
}

function formatPersonMatchDescription(
  firstCompany: CompanyCapture,
  firstPerson: ComparablePerson,
  secondCompany: CompanyCapture,
  secondPerson: ComparablePerson,
): string {
  return `${companyShortName(firstCompany)}（${firstPerson.role}）与${companyShortName(secondCompany)}（${secondPerson.role}）姓名一致：${firstPerson.original}`;
}

function formatPersonOriginalValue(person: ComparablePerson): string {
  return `${person.original}（${person.role}）`;
}

function companyShortName(company: CompanyCapture): string {
  return company.shortName || company.companyName;
}

function collectEmails(company: CompanyCapture): string[] {
  return Array.from(new Set(collectOriginalEmails(company).map(normalizeEmail).filter(Boolean)));
}

function collectOriginalEmails(company: CompanyCapture): string[] {
  const values = [...(company.emails ?? []), company.email ?? ""].filter(Boolean);
  return Array.from(new Set(values));
}

function makePairEvidence(
  kind: EvidenceKind,
  strength: EvidenceStrength,
  riskLevel: RiskLevel,
  companies: [CompanyCapture, CompanyCapture],
  fieldLabel: string,
  matchedValue: string,
  originalValues: string[],
  normalizedValues: string[],
  description: string,
): EvidenceItem {
  return makeEvidence({
    kind,
    strength,
    riskLevel,
    companies,
    fieldLabel,
    matchedValue,
    originalValues,
    normalizedValues,
    description,
  });
}

function makeEvidence(input: {
  kind: EvidenceKind;
  strength: EvidenceStrength;
  riskLevel: RiskLevel;
  companies: CompanyCapture[];
  fieldLabel: string;
  matchedValue: string;
  originalValues: string[];
  normalizedValues: string[];
  description: string;
}): EvidenceItem {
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
  };
}
