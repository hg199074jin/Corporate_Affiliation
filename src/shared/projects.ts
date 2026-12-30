import { evaluateEvidenceAtPurchase, type PurchaseValidity } from "./purchaseTiming";
import type { CompanyCapture, EvidenceItem, HistoryRecord } from "./types";

export interface ProjectBatch {
  id: string;
  name: string;
  procurementDate: string | null;
  companyIds: string[];
  companyNames: string[];
  companySubjectKeys?: string[];
  recordIds: string[];
  createdAt: number;
  notes?: string;
}

export interface ManualExclusion {
  evidenceId: string;
  companyPair?: string;
  personName?: string;
  reason: string;
  createdAt: number;
}

export interface AuditProject {
  schemaVersion: "2.0";
  id: string;
  name: string;
  auditedEntity: string;
  auditYear: string;
  procurementMatter: string;
  procurementDate: string | null;
  createdAt: number;
  updatedAt: number;
  batches: ProjectBatch[];
  records: HistoryRecord[];
  exclusions: ManualExclusion[];
  notes?: string;
}

export interface ProjectTimingFact {
  batchId: string;
  batchName: string;
  companyName: string;
  procurementDate: string | null;
  changeDate: string;
  item: string;
  daysFromProcurement: number | null;
  window: "1m" | "3m" | "6m" | "outside";
}

export interface ProjectPurchaseFinding {
  batchId: string;
  batchName: string;
  procurementDate: string | null;
  evidenceId: string;
  companyNames: string[];
  kind: EvidenceItem["kind"];
  strength: EvidenceItem["strength"];
  ruleId?: string;
  description: string;
  asOfPurchaseStatus: PurchaseValidity;
  asOfPurchaseNote: string;
  effectivePeriod?: { start: string | null; end: string | null } | null;
}

export interface ProjectAnalysis {
  projectId: string;
  batchCount: number;
  uniqueCompanyCount: number;
  supplierFrequency: Array<{ companyName: string; batches: number; records: number }>;
  repeatedRecords: Array<{ companyName: string; batches: number }>;
  fixedCombinations: Array<{ companyNames: string[]; count: number }>;
  fixedCombinationAlerts: Array<{ companyNames: string[]; count: number }>;
  timingFacts: ProjectTimingFact[];
  synchronizedChanges: Array<{ batchId: string; batchName: string; item: string; companyNames: string[]; dates: string[] }>;
  purchaseStatusCounts: Record<PurchaseValidity, number>;
  purchaseFindings: ProjectPurchaseFinding[];
  suspectedDuplicateBatches: Array<{
    procurementDate: string;
    batchIds: string[];
    batchNames: string[];
    companyNames: string[];
  }>;
  exclusionCount: number;
}

export function createEmptyProject(input: {
  name: string;
  auditedEntity: string;
  auditYear: string;
  procurementMatter: string;
  procurementDate: string | null;
  now?: number;
}): AuditProject {
  const now = input.now ?? Date.now();
  return {
    schemaVersion: "2.0",
    id: `project-${now}`,
    name: input.name.trim() || "未命名审计项目",
    auditedEntity: input.auditedEntity.trim(),
    auditYear: input.auditYear.trim(),
    procurementMatter: input.procurementMatter.trim(),
    procurementDate: normalizeDate(input.procurementDate),
    createdAt: now,
    updatedAt: now,
    batches: [],
    records: [],
    exclusions: [],
  };
}

export function addRecordAsBatch(
  project: AuditProject,
  record: HistoryRecord,
  input: { batchName?: string; procurementDate?: string | null; now?: number } = {},
): AuditProject {
  const now = input.now ?? Date.now();
  const exists = project.records.some((item) => item.id === record.id);
  const records = exists
    ? project.records.map((item) => (item.id === record.id ? record : item))
    : [...project.records, record];
  const registry = buildSubjectRegistry(records);
  const recordsById = new Map(records.map((item) => [item.id, item]));
  const companyNames = record.result.companies.map((company, index) => record.companyNames[index] ?? company.companyName);
  const subjectKeys = record.result.companies.map((company) => registry.keyForCapture(company));
  const companyIds = companyNames.map((_, index) => record.result.companyIds[index] ?? `company-${index}`);
  const procurementDate = normalizeDate(input.procurementDate) ?? project.procurementDate;
  const batch: ProjectBatch = {
    id: `batch-${now}-${project.batches.length + 1}`,
    name: input.batchName?.trim() || `第 ${project.batches.length + 1} 批`,
    procurementDate,
    companyIds,
    companyNames,
    companySubjectKeys: subjectKeys,
    recordIds: [record.id],
    createdAt: now,
  };
  const batchKey = batchLogicalKey({ keys: subjectKeys, names: companyNames }, batch);
  const existingIndex = project.batches.findIndex((item) => {
    const subjects = resolveBatchSubjects(item, registry, recordsById);
    return batchLogicalKey(subjects, item) === batchKey;
  });
  if (existingIndex >= 0) {
    const existing = project.batches[existingIndex];
    const updated: ProjectBatch = {
      ...existing,
      name: input.batchName?.trim() || existing.name,
      procurementDate,
      companyIds,
      companyNames,
      companySubjectKeys: subjectKeys,
      recordIds: [record.id],
    };
    return {
      ...project,
      updatedAt: now,
      records,
      batches: project.batches.map((item, index) => (index === existingIndex ? updated : item)),
    };
  }
  return {
    ...project,
    updatedAt: now,
    records,
    batches: [...project.batches, batch],
  };
}

export function addExclusion(project: AuditProject, exclusion: ManualExclusion): AuditProject {
  return {
    ...project,
    updatedAt: exclusion.createdAt,
    exclusions: [...project.exclusions.filter((item) => item.evidenceId !== exclusion.evidenceId), exclusion],
  };
}

export function analyzeProject(project: AuditProject): ProjectAnalysis {
  const frequency = new Map<string, { companyName: string; batches: Set<string>; records: Set<string> }>();
  const comboMap = new Map<string, { companyNames: string[]; count: number }>();
  const timingFacts: ProjectTimingFact[] = [];
  const synchronizedChanges: ProjectAnalysis["synchronizedChanges"] = [];
  const purchaseStatusCounts: Record<PurchaseValidity, number> = {
    valid: 0,
    possible: 0,
    sequential: 0,
    current_only: 0,
    unknown: 0,
  };
  const purchaseFindings: ProjectPurchaseFinding[] = [];
  const duplicateSuspicion = new Map<
    string,
    { procurementDate: string; batchIds: string[]; batchNames: string[]; companyNames: string[] }
  >();
  const registry = buildSubjectRegistry(project.records);
  const recordsById = new Map(project.records.map((item) => [item.id, item]));
  const seenBatches = new Set<string>();
  const synchronizedKeys = new Set<string>();
  let uniqueBatchCount = 0;

  for (const batch of project.batches) {
    const subjects = resolveBatchSubjects(batch, registry, recordsById);
    const logicalKey = batchLogicalKey(subjects, batch);
    if (seenBatches.has(logicalKey)) {
      continue;
    }
    seenBatches.add(logicalKey);
    uniqueBatchCount += 1;
    const batchProcurementDate = normalizeDate(batch.procurementDate) ?? normalizeDate(project.procurementDate);
    for (const recordId of new Set(batch.recordIds)) {
      const record = recordsById.get(recordId);
      if (!record) {
        continue;
      }
      for (const item of record.result.evidence) {
        if (item.reviewStatus === "excluded" || item.strength === "statusAttention") {
          continue;
        }
        const evaluation = evaluateEvidenceAtPurchase(item, record.result.companies, batchProcurementDate);
        purchaseStatusCounts[evaluation.status] += 1;
        purchaseFindings.push({
          batchId: batch.id,
          batchName: batch.name,
          procurementDate: batchProcurementDate,
          evidenceId: item.id,
          companyNames: item.companyNames,
          kind: item.kind,
          strength: item.strength,
          ruleId: item.ruleId,
          description: item.description,
          asOfPurchaseStatus: evaluation.status,
          asOfPurchaseNote: evaluation.note,
          effectivePeriod:
            evaluation.effectivePeriod !== undefined ? evaluation.effectivePeriod : item.effectivePeriod ?? null,
        });
      }
    }

    const uniqueSubjects = subjects.keys
      .map((key, index) => ({ key, name: registry.displayName(key) || subjects.names[index] || key }))
      .filter((subject, index, array) => array.findIndex((item) => item.key === subject.key) === index)
      .sort((left, right) => left.key.localeCompare(right.key));
    const names = uniqueSubjects.map((item) => item.name);
    const comboKey = uniqueSubjects.map((item) => item.key).join("|");
    if (batchProcurementDate && uniqueSubjects.length > 0) {
      const suspicionKey = `${batchProcurementDate}|${comboKey}`;
      const group =
        duplicateSuspicion.get(suspicionKey) ?? {
          procurementDate: batchProcurementDate,
          batchIds: [],
          batchNames: [],
          companyNames: names,
        };
      if (!group.batchIds.includes(batch.id)) {
        group.batchIds.push(batch.id);
        group.batchNames.push(batch.name);
      }
      duplicateSuspicion.set(suspicionKey, group);
    }
    if (comboKey) {
      const existing = comboMap.get(comboKey) ?? { companyNames: names, count: 0 };
      existing.count += 1;
      comboMap.set(comboKey, existing);
    }
    for (const subject of uniqueSubjects) {
      const entry =
        frequency.get(subject.key) ??
        { companyName: subject.name, batches: new Set<string>(), records: new Set<string>() };
      entry.batches.add(batch.id);
      for (const recordId of batch.recordIds) {
        entry.records.add(recordId);
      }
      frequency.set(subject.key, entry);
    }
    for (const recordId of new Set(batch.recordIds)) {
      const record = project.records.find((item) => item.id === recordId);
      if (!record) {
        continue;
      }
      for (const company of record.result.companies) {
        const companyKey = registry.keyForCapture(company);
        const companyName = registry.displayName(companyKey) || company.companyName;
        const allChanges = [
          ...(company.changeRecords ?? []),
          ...(company.shareholderChanges ?? []).map((item) => ({
            date: item.date,
            item: item.item,
            before: item.before,
            after: item.after,
          })),
        ];
        for (const change of allChanges) {
          const timing = classifyTiming(change.date, batch.procurementDate ?? project.procurementDate);
          if (timing.window !== "outside") {
            timingFacts.push({
              batchId: batch.id,
              batchName: batch.name,
              companyName,
              procurementDate: batch.procurementDate ?? project.procurementDate,
              changeDate: change.date,
              item: change.item,
              daysFromProcurement: timing.days,
              window: timing.window,
            });
          }
        }
      }
    }
    const batchEvents = Array.from(new Set(batch.recordIds)).flatMap((recordId) => {
      const record = project.records.find((item) => item.id === recordId);
      if (!record) {
        return [];
      }
      return record.result.companies.flatMap((company) =>
        [...(company.changeRecords ?? []), ...(company.shareholderChanges ?? [])].map((change) => ({
          companyKey: registry.keyForCapture(company),
          companyName: registry.displayName(registry.keyForCapture(company)) || company.companyName,
          date: change.date,
          item: change.item,
        })),
      );
    });
    for (let left = 0; left < batchEvents.length; left += 1) {
      for (let right = left + 1; right < batchEvents.length; right += 1) {
        const firstEvent = batchEvents[left];
        const secondEvent = batchEvents[right];
        if (firstEvent.companyKey === secondEvent.companyKey || firstEvent.item !== secondEvent.item) {
          continue;
        }
        const days = classifyTiming(secondEvent.date, firstEvent.date).days;
        if (days === null || Math.abs(days) > 31) {
          continue;
        }
        const events = [firstEvent, secondEvent].sort((a, b) => a.companyKey.localeCompare(b.companyKey));
        const companyNames = events.map((event) => event.companyName);
        const key = `${batch.id}|${firstEvent.item}|${events.map((event) => event.companyKey).join("|")}`;
        if (!synchronizedKeys.has(key)) {
          synchronizedKeys.add(key);
          synchronizedChanges.push({
            batchId: batch.id,
            batchName: batch.name,
            item: firstEvent.item,
            companyNames,
            dates: [firstEvent.date, secondEvent.date].sort(),
          });
        }
      }
    }
  }

  const supplierFrequency = Array.from(frequency.values())
    .map((entry) => ({ companyName: entry.companyName, batches: entry.batches.size, records: entry.records.size }))
    .sort((left, right) => right.batches - left.batches);
  const repeatedRecords = supplierFrequency.filter((item) => item.batches >= 2);
  const fixedCombinations = Array.from(comboMap.values())
    .filter((item) => item.count >= 2)
    .sort((left, right) => right.count - left.count);
  const fixedCombinationAlerts = fixedCombinations.filter((item) => item.count >= 3);

  return {
    projectId: project.id,
    batchCount: uniqueBatchCount,
    uniqueCompanyCount: supplierFrequency.length,
    supplierFrequency,
    repeatedRecords,
    fixedCombinations,
    fixedCombinationAlerts,
    timingFacts,
    synchronizedChanges,
    purchaseStatusCounts,
    purchaseFindings,
    suspectedDuplicateBatches: Array.from(duplicateSuspicion.values()).filter(
      (group) => group.batchIds.length >= 2,
    ),
    exclusionCount: project.exclusions.length,
  };
}

interface SubjectRegistry {
  keyForCapture: (company: CompanyCapture) => string;
  keyForName: (name: string) => string;
  displayName: (key: string) => string;
}

interface ResolvedBatchSubjects {
  keys: string[];
  names: string[];
}

function normalizeCreditCode(value: string | null | undefined): string | null {
  const cleaned = (value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/复制|点击/g, "")
    .toUpperCase();
  return cleaned || null;
}

function normalizeCompanyName(value: string | null | undefined): string {
  return (value ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function buildSubjectRegistry(records: HistoryRecord[]): SubjectRegistry {
  const captures: CompanyCapture[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    for (const company of record.result.companies) {
      const marker = `${record.id}|${company.id}|${company.creditCode ?? ""}|${company.companyName}`;
      if (!seen.has(marker)) {
        seen.add(marker);
        captures.push(company);
      }
    }
  }
  const codesByName = new Map<string, Set<string>>();
  const codeDisplay = new Map<string, { name: string; at: number }>();
  const legacyDisplay = new Map<string, string>();
  for (const company of captures) {
    const code = normalizeCreditCode(company.creditCode);
    const names = [company.companyName, ...(company.formerNames ?? [])]
      .map(normalizeCompanyName)
      .filter(Boolean);
    if (code) {
      const key = `uscc:${code}`;
      const at = Number(company.capturedAt) || 0;
      const existing = codeDisplay.get(key);
      if (!existing || at >= existing.at) {
        codeDisplay.set(key, { name: company.companyName || existing?.name || key, at });
      }
      for (const name of names) {
        const set = codesByName.get(name) ?? new Set<string>();
        set.add(key);
        codesByName.set(name, set);
      }
    } else {
      const name = normalizeCompanyName(company.companyName);
      const key = `name:${name || company.id}`;
      if (!legacyDisplay.has(key)) {
        legacyDisplay.set(key, company.companyName || key);
      }
    }
  }

  const keyForName = (name: string): string => {
    const normalized = normalizeCompanyName(name);
    if (!normalized) {
      return `name:${name}`;
    }
    const codes = codesByName.get(normalized);
    if (codes && codes.size === 1) {
      return Array.from(codes)[0];
    }
    return `name:${normalized}`;
  };

  const keyForCapture = (company: CompanyCapture): string => {
    const code = normalizeCreditCode(company.creditCode);
    return code ? `uscc:${code}` : keyForName(company.companyName);
  };

  const displayName = (key: string): string => {
    if (codeDisplay.has(key)) {
      return codeDisplay.get(key)!.name;
    }
    if (legacyDisplay.has(key)) {
      return legacyDisplay.get(key)!;
    }
    if (key.startsWith("uscc:") || key.startsWith("name:")) {
      return key.slice(key.indexOf(":") + 1);
    }
    return key;
  };

  return { keyForCapture, keyForName, displayName };
}

function resolveBatchSubjects(
  batch: ProjectBatch,
  registry: SubjectRegistry,
  recordsById: Map<string, HistoryRecord>,
): ResolvedBatchSubjects {
  const keys: string[] = [];
  const names: string[] = [];
  const used = new Set<string>();
  const candidates = Array.from(new Set(batch.recordIds)).flatMap(
    (recordId) => recordsById.get(recordId)?.result.companies ?? [],
  );
  const add = (key: string, fallbackName: string): void => {
    if (!key || used.has(key)) {
      return;
    }
    used.add(key);
    keys.push(key);
    names.push(registry.displayName(key) || fallbackName);
  };

  if (batch.companyNames.length > 0) {
    batch.companyNames.forEach((rawName, index) => {
      const normalized = normalizeCompanyName(rawName);
      const id = batch.companyIds[index];
      const capture =
        candidates.find((company) => id && company.id === id) ??
        candidates.find(
          (company) =>
            normalizeCompanyName(company.companyName) === normalized ||
            (company.formerNames ?? []).some((formerName) => normalizeCompanyName(formerName) === normalized),
        );
      if (capture) {
        add(registry.keyForCapture(capture), rawName);
        return;
      }
      const stored = batch.companySubjectKeys?.[index];
      if (stored?.startsWith("uscc:")) {
        add(stored, rawName);
        return;
      }
      add(registry.keyForName(rawName), rawName);
    });
  } else {
    for (const [index, stored] of (batch.companySubjectKeys ?? []).entries()) {
      if (stored.startsWith("uscc:")) {
        add(stored, registry.displayName(stored) || `公司${index + 1}`);
      } else {
        const name = registry.displayName(stored);
        add(registry.keyForName(name), name);
      }
    }
  }
  return { keys, names };
}

function batchLogicalKey(subjects: ResolvedBatchSubjects, batch: ProjectBatch): string {
  const date = normalizeDate(batch.procurementDate);
  const businessName = (batch.name ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
  const subjectPart = subjects.keys.length > 0 ? [...subjects.keys].sort().join("|") : "";
  if (date && subjectPart && businessName) {
    return `name:${businessName}|date:${date}|subjects:${subjectPart}`;
  }
  const recordPart = [...batch.recordIds].sort().join(",");
  return `name:${businessName}|date:${date ?? "null"}|subjects:${subjectPart}|records:${recordPart}`;
}

export function classifyTiming(
  changeDate: string,
  procurementDate: string | null | undefined,
): { window: "1m" | "3m" | "6m" | "outside"; days: number | null } {
  const change = parseDay(changeDate);
  const procurement = parseDay(procurementDate ?? "");
  if (change === null || procurement === null) {
    return { window: "outside", days: null };
  }
  const days = change - procurement;
  const absDays = Math.abs(days);
  if (absDays <= 31) {
    return { window: "1m", days };
  }
  if (absDays <= 92) {
    return { window: "3m", days };
  }
  if (absDays <= 184) {
    return { window: "6m", days };
  }
  return { window: "outside", days };
}

export function importProjectJson(json: string): AuditProject {
  const parsed = JSON.parse(json) as Partial<AuditProject>;
  if (parsed.schemaVersion !== "2.0" || !parsed.id || !Array.isArray(parsed.batches) || !Array.isArray(parsed.records)) {
    throw new Error("项目 JSON 格式不符合 V2.0 schema");
  }
  return {
    schemaVersion: "2.0",
    id: String(parsed.id),
    name: String(parsed.name ?? "导入项目"),
    auditedEntity: String(parsed.auditedEntity ?? ""),
    auditYear: String(parsed.auditYear ?? ""),
    procurementMatter: String(parsed.procurementMatter ?? ""),
    procurementDate: normalizeDate(parsed.procurementDate ?? null),
    createdAt: Number(parsed.createdAt ?? Date.now()),
    updatedAt: Number(parsed.updatedAt ?? Date.now()),
    batches: Array.isArray(parsed.batches) ? parsed.batches : [],
    records: Array.isArray(parsed.records) ? parsed.records : [],
    exclusions: Array.isArray(parsed.exclusions) ? parsed.exclusions : [],
    notes: typeof parsed.notes === "string" ? parsed.notes : undefined,
  };
}

function normalizeDate(value: string | null | undefined): string | null {
  const cleaned = (value ?? "").trim();
  if (!cleaned) {
    return null;
  }
  const matched = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  return matched ? `${matched[1]}-${matched[2].padStart(2, "0")}-${matched[3].padStart(2, "0")}` : null;
}

function parseDay(value: string): number | null {
  const matched = (value ?? "").trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!matched) {
    return null;
  }
  const time = Date.UTC(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3]));
  return Number.isFinite(time) ? Math.floor(time / 86_400_000) : null;
}
