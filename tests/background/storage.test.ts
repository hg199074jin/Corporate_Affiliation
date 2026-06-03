import { compareCompanies } from "../../src/shared/comparator";
import {
  readCaptures,
  readCurrentComparison,
  readHistory,
  writeCaptures,
  writeCurrentComparison,
  writeHistory,
} from "../../src/background/storage";
import type { HistoryRecord } from "../../src/shared/types";
import { activeCompanyWithMatchingPhone, activeCompanyWithTwoPhones } from "../fixtures/companyData";

beforeEach(async () => {
  await chrome.storage.local.clear();
});

describe("background storage wrappers", () => {
  it("reads and writes the current capture list", async () => {
    await writeCaptures([activeCompanyWithTwoPhones]);

    await expect(readCaptures()).resolves.toEqual([activeCompanyWithTwoPhones]);
  });

  it("reads and writes the current comparison", async () => {
    const result = compareCompanies([activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone], 1000);

    await writeCurrentComparison(result);

    await expect(readCurrentComparison()).resolves.toEqual(result);
  });

  it("reads and writes history records", async () => {
    const result = compareCompanies([activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone], 1000);
    const record: HistoryRecord = {
      id: "history-1",
      title: "云合数据、杭州云科",
      shortNames: ["云合数据", "杭州云科"],
      companyNames: result.companies.map((company) => company.companyName),
      createdAt: 1000,
      updatedAt: 1000,
      result,
    };

    await writeHistory([record]);

    await expect(readHistory()).resolves.toEqual([record]);
  });

  it("falls back safely when storage contains malformed values", async () => {
    await chrome.storage.local.set({
      corporateAffiliationCaptures: { bad: "captures" },
      corporateAffiliationCurrentComparison: "bad comparison",
      corporateAffiliationHistory: { bad: "history" },
    });

    await expect(readCaptures()).resolves.toEqual([]);
    await expect(readCurrentComparison()).resolves.toBeNull();
    await expect(readHistory()).resolves.toEqual([]);
  });
});
