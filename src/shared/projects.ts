import type { HistoryRecord } from "./types";

export interface ProjectBatch {
  id: string;
  name: string;
  procurementDate: string | null;
  companyIds: string[];
  companyNames: string[];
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
  const records = exists ? project.records : [...project.records, record];
  const batch: ProjectBatch = {
    id: `batch-${now}-${project.batches.length + 1}`,
    name: input.batchName?.trim() || `第 ${project.batches.length + 1} 批`,
    procurementDate: normalizeDate(input.procurementDate) ?? project.procurementDate,
    companyIds: record.companyNames.map((_, index) => record.result.companyIds[index] ?? `company-${index}`),
    companyNames: record.companyNames,
    recordIds: [record.id],
    createdAt: now,
  };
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

  for (const batch of project.batches) {
    const names = Array.from(new Set(batch.companyNames.filter(Boolean)));
    const comboKey = [...names].sort().join("|");
    if (comboKey) {
      const existing = comboMap.get(comboKey) ?? { companyNames: names, count: 0 };
      existing.count += 1;
      comboMap.set(comboKey, existing);
    }
    for (const companyName of names) {
      const key = companyName;
      const entry = frequency.get(key) ?? { companyName, batches: new Set<string>(), records: new Set<string>() };
      entry.batches.add(batch.id);
      for (const recordId of batch.recordIds) {
        entry.records.add(recordId);
      }
      frequency.set(key, entry);
    }
    for (const recordId of batch.recordIds) {
      const record = project.records.find((item) => item.id === recordId);
      if (!record) {
        continue;
      }
      for (const company of record.result.companies) {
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
              companyName: company.companyName,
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
    const batchEvents = batch.recordIds.flatMap((recordId) => {
      const record = project.records.find((item) => item.id === recordId);
      if (!record) {
        return [];
      }
      return record.result.companies.flatMap((company) =>
        [...(company.changeRecords ?? []), ...(company.shareholderChanges ?? [])].map((change) => ({
          companyName: company.companyName,
          date: change.date,
          item: change.item,
        })),
      );
    });
    for (let left = 0; left < batchEvents.length; left += 1) {
      for (let right = left + 1; right < batchEvents.length; right += 1) {
        const firstEvent = batchEvents[left];
        const secondEvent = batchEvents[right];
        if (firstEvent.companyName === secondEvent.companyName || firstEvent.item !== secondEvent.item) {
          continue;
        }
        const days = classifyTiming(secondEvent.date, firstEvent.date).days;
        if (days === null || Math.abs(days) > 31) {
          continue;
        }
        const companyNames = Array.from(new Set([firstEvent.companyName, secondEvent.companyName]));
        const key = `${batch.id}|${firstEvent.item}|${companyNames.sort().join("|")}`;
        if (!synchronizedChanges.some((item) => `${item.batchId}|${item.item}|${[...item.companyNames].sort().join("|")}` === key)) {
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
    batchCount: project.batches.length,
    uniqueCompanyCount: supplierFrequency.length,
    supplierFrequency,
    repeatedRecords,
    fixedCombinations,
    fixedCombinationAlerts,
    timingFacts,
    synchronizedChanges,
    exclusionCount: project.exclusions.length,
  };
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
