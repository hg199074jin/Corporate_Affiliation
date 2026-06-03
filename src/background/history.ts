import { readHistory, writeHistory } from "./storage";
import type { CompanyCapture, ComparisonResult, HistoryRecord } from "../shared/types";

const HISTORY_LIMIT = 20;

export async function appendHistoryRecord(result: ComparisonResult, now = Date.now()): Promise<HistoryRecord> {
  const currentHistory = await readHistory();
  const latestRecord = currentHistory[0];

  if (latestRecord && isSameComparisonScope(latestRecord.result, result)) {
    const record = {
      ...makeHistoryRecord(result, now),
      id: latestRecord.id,
      createdAt: latestRecord.createdAt,
      updatedAt: now,
    };
    await writeHistory([record, ...currentHistory.slice(1)]);

    return record;
  }

  const record = makeHistoryRecord(result, now);
  const nextHistory = [record, ...currentHistory].slice(0, HISTORY_LIMIT);

  await writeHistory(nextHistory);

  return record;
}

export function makeHistoryRecord(result: ComparisonResult, now = Date.now()): HistoryRecord {
  const shortNames = result.companies.map((company) => company.shortName || company.companyName);

  return {
    id: `history-${now}-${result.id}`,
    title: buildHistoryTitle(result.companies),
    shortNames,
    companyNames: result.companies.map((company) => company.companyName),
    createdAt: now,
    updatedAt: now,
    result,
  };
}

export function buildHistoryTitle(companies: CompanyCapture[]): string {
  const shortNames = companies.map((company) => company.shortName || company.companyName).filter(Boolean);
  const leadingNames = shortNames.slice(0, 3).join("、");

  if (shortNames.length <= 3) {
    return leadingNames;
  }

  return `${leadingNames} 等${shortNames.length}家`;
}

function isSameComparisonScope(first: ComparisonResult, second: ComparisonResult): boolean {
  return first.companyIds.join("\u0000") === second.companyIds.join("\u0000");
}
