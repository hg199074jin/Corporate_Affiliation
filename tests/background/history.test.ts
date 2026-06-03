import { appendHistoryRecord, buildHistoryTitle } from "../../src/background/history";
import { readHistory } from "../../src/background/storage";
import { compareCompanies } from "../../src/shared/comparator";
import type { CompanyCapture, ComparisonResult } from "../../src/shared/types";
import { activeCompanyWithTwoPhones, unrelatedCompany } from "../fixtures/companyData";

beforeEach(async () => {
  await chrome.storage.local.clear();
});

function capture(index: number): CompanyCapture {
  return {
    ...unrelatedCompany,
    id: `company-${index}`,
    companyName: `测试公司${index}有限公司`,
    shortName: `公司${index}`,
    phones: [`1380000${String(index).padStart(4, "0")}`],
    email: `company${index}@example.cn`,
    executives: [],
  };
}

function result(index: number, companies: CompanyCapture[] = [capture(index), activeCompanyWithTwoPhones]): ComparisonResult {
  return {
    ...compareCompanies(companies, 1000 + index),
    id: `comparison-${index}`,
    comparedAt: 1000 + index,
  };
}

describe("history records", () => {
  it("appends one record", async () => {
    const record = await appendHistoryRecord(result(1), 2001);

    await expect(readHistory()).resolves.toEqual([record]);
  });

  it("preserves newest records first", async () => {
    await appendHistoryRecord(result(1), 2001);
    await appendHistoryRecord(result(2), 2002);

    const records = await readHistory();

    expect(records.map((record) => record.result.id)).toEqual(["comparison-2", "comparison-1"]);
  });

  it("keeps only the latest 20 records after 21 writes", async () => {
    for (let index = 1; index <= 21; index += 1) {
      await appendHistoryRecord(result(index), 2000 + index);
    }

    const records = await readHistory();

    expect(records).toHaveLength(20);
    expect(records[0].result.id).toBe("comparison-21");
    expect(records.at(-1)?.result.id).toBe("comparison-2");
  });

  it("builds a history title from the first 3 short names plus total company count", () => {
    expect(buildHistoryTitle([capture(1), capture(2), capture(3), capture(4)])).toBe("公司1、公司2、公司3 等4家");
  });
});
