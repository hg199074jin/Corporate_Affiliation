import { buildComparisonConclusion } from "./conclusion";
import { getPhoneTail, normalizeAddressTokens, normalizeEmail, normalizePersonName, normalizePhoneList } from "./normalize";
import type { CompanyCapture, ComparisonResult, EvidenceItem, EvidenceKind, RiskLevel } from "./types";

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
}

export function compareCompanies(companies: CompanyCapture[], comparedAt = Date.now()): ComparisonResult {
  const evidence: EvidenceItem[] = [];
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

  const builtConclusion = buildComparisonConclusion(companies, evidence);

  return {
    id: `comparison-${comparedAt}`,
    comparedAt,
    companies,
    companyIds: companies.map((company) => company.id),
    riskLevel: builtConclusion.riskLevel,
    conclusion: builtConclusion.conclusion,
    summary: builtConclusion.summary,
    evidence,
    warnings: builtConclusion.warnings,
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
  evidence.push(...comparePeople(first, second, legalMatches ? firstLegal : ""));
  evidence.push(...compareAddresses(first, second));

  return evidence;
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

  return evidence;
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
  const sharedTokens = first.addressTokens.filter((token) => second.addressTokens.includes(token));

  if (sharedTokens.length < 2) {
    return [];
  }

  return [
    makeEvidence({
      kind: "addressSimilarity",
      strength: "suspicious",
      riskLevel: "low",
      companies: [first.company, second.company],
      fieldLabel: "注册地址",
      matchedValue: sharedTokens.join("、"),
      originalValues: [first.company.address ?? "", second.company.address ?? ""],
      normalizedValues: sharedTokens,
      description: "两家企业注册地址存在多个相同关键地址片段",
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
