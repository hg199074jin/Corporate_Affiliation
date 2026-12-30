import { getCaptureSource } from "./cicpa";
import type { CompanyCapture, DataSource, SourceConflict } from "./types";

const SCALAR_LABELS: Array<[keyof CompanyCapture, string]> = [
  ["legalRepresentative", "法定代表人"],
  ["status", "登记状态"],
  ["establishmentDate", "成立日期"],
  ["address", "注册/企业地址"],
  ["website", "官网"],
];

const ARRAY_FIELDS: Array<keyof CompanyCapture> = [
  "phones",
  "emails",
  "formerNames",
  "shareholders",
  "personnelChanges",
  "changeRecords",
  "shareholderChanges",
  "executives",
  "shareholderDetails",
  "actualControllers",
  "beneficialOwners",
  "beneficialShareholders",
  "outboundInvestments",
  "branches",
  "groupAffiliations",
  "addressRecords",
  "biddingRecords",
  "administrativeLicenses",
  "customers",
  "recruitmentRecords",
  "qualificationCertificates",
  "annualReportLinks",
  "partners",
  "websiteRecords",
  "intellectualPropertyRecords",
  "judicialRecords",
  "guaranteeRecords",
  "financingRecords",
];

const ARRAY_KEYS: Partial<Record<keyof CompanyCapture, (item: any) => string>> = {
  phones: (item) => String(item).replace(/\D/g, ""),
  emails: (item) => String(item).trim().toLowerCase(),
  formerNames: (item) => String(item).trim(),
  shareholders: (item) => String(item).trim(),
  personnelChanges: (item) => `${item.date}|${item.item}|${item.before}|${item.after}`,
  changeRecords: (item) => `${item.date}|${item.item}|${item.before}|${item.after}`,
  shareholderChanges: (item) => `${item.date}|${item.item}|${item.before}|${item.after}`,
  executives: (item) => `${item.name}|${item.role ?? ""}`,
  shareholderDetails: (item) => `${item.name}|${item.ratioText ?? item.ratio ?? ""}`,
  actualControllers: (item) => `${item.name}|${item.sourceSection ?? ""}`,
  beneficialOwners: (item) => `${item.name}|${item.benefitRatio ?? ""}`,
  beneficialShareholders: (item) => `${item.name}|${item.benefitRatio ?? ""}`,
  outboundInvestments: (item) => `${item.companyName}|${item.ratioText ?? item.totalRatio ?? ""}`,
  branches: (item) => `${item.name}|${item.manager ?? ""}`,
  groupAffiliations: (item) => `${item.groupName}|${item.parentName ?? ""}`,
  addressRecords: (item) => `${item.address}|${item.kind}|${item.date ?? ""}`,
  biddingRecords: (item) => `${item.announcementId ?? ""}|${item.title}|${item.tenderer ?? ""}|${item.date ?? ""}`,
  administrativeLicenses: (item) => `${item.certificateNo}|${item.name ?? ""}`,
  customers: (item) => `${item.customerName}|${item.date ?? ""}`,
  recruitmentRecords: (item) => `${item.position}|${item.publishDate ?? ""}|${item.location ?? ""}`,
  qualificationCertificates: (item) => `${item.certificateNo}|${item.name ?? ""}`,
  annualReportLinks: (item) => `${item.year ?? ""}|${item.url}`,
  partners: (item) => `${item.name}|${item.role}`,
  websiteRecords: (item) => `${item.domain}|${item.icpNumber ?? ""}`,
  intellectualPropertyRecords: (item) => `${item.kind}|${item.identifier}`,
  judicialRecords: (item) => `${item.category}|${item.caseNo ?? ""}|${item.title ?? ""}|${item.date ?? ""}`,
  guaranteeRecords: (item) => `${item.kind}|${item.party ?? ""}|${item.counterparty ?? ""}|${item.subject ?? ""}|${item.startDate ?? ""}`,
  financingRecords: (item) => `${item.eventDate ?? ""}|${item.title}`,
};

export function stripSourceMetadata(company: CompanyCapture): CompanyCapture {
  const { sourceSnapshots: _snapshots, sourceConflicts: _conflicts, ...rest } = company;
  return { ...rest, source: getCaptureSource(company) };
}

export function consolidateCaptures(captures: CompanyCapture[]): CompanyCapture[] {
  const groups = new Map<string, CompanyCapture[]>();
  for (const raw of captures) {
    const company = raw;
    const creditCode = (company.creditCode ?? "").replace(/\s+/g, "").toUpperCase();
    const key = creditCode
      ? `uscc:${creditCode}`
      : `single:${getCaptureSource(company)}:${company.id}`;
    groups.set(key, [...(groups.get(key) ?? []), company]);
  }
  return Array.from(groups.values()).map(mergeCaptureGroup);
}

function mergeCaptureGroup(group: CompanyCapture[]): CompanyCapture {
  if (group.length === 1) {
    return group[0];
  }
  const snapshots: Partial<Record<DataSource, CompanyCapture>> = {};
  for (const company of group) {
    const source = getCaptureSource(company);
    const existing = snapshots[source];
    if (!existing || (company.capturedAt ?? 0) >= (existing.capturedAt ?? 0)) {
      snapshots[source] = stripSourceMetadata(company);
    }
  }
  const riskbird = snapshots.riskbird;
  const cicpa = snapshots.cicpa;
  const primary = riskbird ?? cicpa!;
  const secondary = riskbird ? cicpa : undefined;
  const merged: CompanyCapture = {
    ...primary,
    source: getCaptureSource(primary),
    sourceSnapshots: snapshots,
    warnings: [...(primary.warnings ?? [])],
  };
  if (secondary) {
    for (const key of [
      "companyName",
      "shortName",
      "status",
      "establishmentDate",
      "legalRepresentative",
      "address",
      "email",
      "companyType",
      "registeredCapital",
      "businessScope",
      "website",
      "creditCode",
    ] as const) {
      if (!merged[key] && secondary[key]) {
        (merged as any)[key] = secondary[key];
      }
    }
    if (!merged.email && merged.emails.length > 0) {
      merged.email = merged.emails[0];
    }
    if (!merged.shortName && merged.companyName) {
      merged.shortName = merged.companyName;
    }
    for (const field of ARRAY_FIELDS) {
      const left = (primary as any)[field];
      const right = (secondary as any)[field];
      if (!Array.isArray(right)) {
        continue;
      }
      const keyFn = ARRAY_KEYS[field] ?? ((item: unknown) => JSON.stringify(item));
      const result: any[] = [];
      const seen = new Set<string>();
      for (const item of [...(Array.isArray(left) ? left : []), ...right]) {
        const key = keyFn(item);
        if (!key || seen.has(key)) {
          continue;
        }
        seen.add(key);
        result.push(item);
      }
      (merged as any)[field] = result;
    }
    if (merged.shareholderDetails && merged.shareholderDetails.length > 0) {
      merged.shareholders = Array.from(new Set(merged.shareholderDetails.map((item) => item.name).filter(Boolean)));
    }
    merged.moduleStatus = {
      ...(secondary.moduleStatus ?? {}),
      ...(primary.moduleStatus ?? {}),
    };
    const conflicts = detectSourceConflicts(primary, secondary);
    if (conflicts.length > 0) {
      merged.sourceConflicts = conflicts;
      const text = conflicts.map((item) => `${item.label}不同（${item.leftSource}：${item.leftValue}；${item.rightSource}：${item.rightValue}）`).join("；");
      merged.warnings = Array.from(new Set([...merged.warnings, `双源快照存在字段冲突，需人工核实：${text}`]));
    }
  }
  return merged;
}

function detectSourceConflicts(left: CompanyCapture, right: CompanyCapture): SourceConflict[] {
  const conflicts: SourceConflict[] = [];
  const leftSource = getCaptureSource(left);
  const rightSource = getCaptureSource(right);
  for (const [field, label] of SCALAR_LABELS) {
    const leftRaw = left[field];
    const rightRaw = right[field];
    if (typeof leftRaw !== "string" || typeof rightRaw !== "string") {
      continue;
    }
    const leftValue = normalizeConflictValue(field, leftRaw);
    const rightValue = normalizeConflictValue(field, rightRaw);
    if (leftValue && rightValue && leftValue !== rightValue) {
      conflicts.push({
        field: String(field),
        label,
        leftSource,
        leftValue: leftRaw.trim(),
        rightSource,
        rightValue: rightRaw.trim(),
      });
    }
  }
  return conflicts;
}

function normalizeConflictValue(field: keyof CompanyCapture, value: string): string {
  const normalized = value.normalize("NFKC").replace(/\s+/g, "").trim().toLowerCase();
  if (!normalized || /^(暂无|无|-|—|未披露)$/.test(normalized)) {
    return "";
  }
  if (field === "website") {
    try {
      const raw = /^[a-z][a-z0-9+.-]*:\/\//i.test(normalized) ? normalized : `https://${normalized}`;
      return new URL(raw).hostname.replace(/^www\./, "");
    } catch {
      return normalized;
    }
  }
  if (field === "establishmentDate") {
    const matched = normalized.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    return matched ? `${matched[1]}-${matched[2].padStart(2, "0")}-${matched[3].padStart(2, "0")}` : normalized;
  }
  return normalized;
}
