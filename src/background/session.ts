import { appendHistoryRecord } from "./history";
import { readCaptures, readCurrentComparison, readHistory, writeCaptures, writeCurrentComparison } from "./storage";
import { compareCompanies } from "../shared/comparator";
import { getCaptureSource } from "../shared/cicpa";
import { consolidateCaptures } from "../shared/sourceMerge";
import type { CompanyCapture, HistoryRecord, SidePanelState } from "../shared/types";

const SOFT_COMPANY_LIMIT = 10;
const SOFT_LIMIT_WARNING = "已采集企业较多，建议分批比对以便复核";

export async function addCapture(capture: CompanyCapture): Promise<SidePanelState> {
  const captures = await readCaptures();
  const incoming = { ...capture };
  const existingIndex = captures.findIndex(
    (item) => {
      const sameSource = getCaptureSource(item) === getCaptureSource(incoming);
      return (
        item.id === incoming.id ||
        (sameSource && Boolean(incoming.sourceUrl) && item.sourceUrl === incoming.sourceUrl) ||
        (sameSource &&
          Boolean(incoming.creditCode && item.creditCode && incoming.creditCode === item.creditCode))
      );
    },
  );
  const nextCaptures = [...captures];

  if (existingIndex >= 0) {
    nextCaptures[existingIndex] = incoming;
  } else {
    nextCaptures.push(incoming);
  }

  await writeCaptures(nextCaptures);
  if (consolidateCaptures(nextCaptures).length >= 2) {
    await generateComparison();
  }

  return getCurrentState();
}

export async function clearCaptures(): Promise<SidePanelState> {
  await writeCaptures([]);
  await writeCurrentComparison(null);

  return getCurrentState();
}

export async function generateComparison(): Promise<{ result: ReturnType<typeof compareCompanies>; record: HistoryRecord }> {
  const captures = consolidateCaptures(await readCaptures());
  const result = compareCompanies(captures);

  if (captures.length > SOFT_COMPANY_LIMIT && !result.warnings.includes(SOFT_LIMIT_WARNING)) {
    result.warnings = [...result.warnings, SOFT_LIMIT_WARNING];
  }

  await writeCurrentComparison(result);
  const record = await appendHistoryRecord(result);

  return { result, record };
}

export async function getCurrentState(): Promise<SidePanelState> {
  const [captures, latestResult, history] = await Promise.all([readCaptures(), readCurrentComparison(), readHistory()]);

  return {
    captures,
    latestResult,
    history,
  };
}

export async function openDetail(recordId: string): Promise<{ url: string }> {
  const url = chrome.runtime.getURL(`src/detail/detail.html?recordId=${encodeURIComponent(recordId)}`);
  await chrome.tabs.create({ url });

  return { url };
}
