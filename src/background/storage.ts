import type { AuditProject } from "../shared/projects";
import type { CompanyCapture, ComparisonResult, HistoryRecord } from "../shared/types";

export const STORAGE_KEYS = {
  captures: "corporateAffiliationCaptures",
  currentComparison: "corporateAffiliationCurrentComparison",
  history: "corporateAffiliationHistory",
  projects: "corporateAffiliationProjects",
} as const;

export async function readCaptures(): Promise<CompanyCapture[]> {
  const value = await readStorageValue(STORAGE_KEYS.captures);
  return Array.isArray(value) ? (value as CompanyCapture[]) : [];
}

export async function writeCaptures(captures: CompanyCapture[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.captures]: captures });
}

export async function readCurrentComparison(): Promise<ComparisonResult | null> {
  const value = await readStorageValue(STORAGE_KEYS.currentComparison);
  return isObject(value) ? (value as unknown as ComparisonResult) : null;
}

export async function writeCurrentComparison(result: ComparisonResult | null): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.currentComparison]: result });
}

export async function readHistory(): Promise<HistoryRecord[]> {
  const value = await readStorageValue(STORAGE_KEYS.history);
  return Array.isArray(value) ? (value as HistoryRecord[]) : [];
}

export async function writeHistory(records: HistoryRecord[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.history]: records });
}

export async function readProjects(): Promise<AuditProject[]> {
  const value = await readStorageValue(STORAGE_KEYS.projects);
  return Array.isArray(value) ? (value as AuditProject[]) : [];
}

export async function writeProjects(projects: AuditProject[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.projects]: projects });
}

async function readStorageValue(key: string): Promise<unknown> {
  const result = await chrome.storage.local.get(key);
  return result[key];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
