import {
  addCapture,
  clearCaptures,
  generateComparison,
  getCurrentState,
} from "../../src/background/session";
import { readHistory } from "../../src/background/storage";
import type { CompanyCapture } from "../../src/shared/types";
import { activeCompanyWithMatchingPhone, activeCompanyWithTwoPhones, unrelatedCompany } from "../fixtures/companyData";

beforeEach(async () => {
  await chrome.storage.local.clear();
});

function capture(index: number): CompanyCapture {
  return {
    ...unrelatedCompany,
    id: `company-${index}`,
    companyName: `测试公司${index}有限公司`,
    shortName: `公司${index}`,
    sourceUrl: `https://www.riskbird.com/ent/company-${index}?entid=company-${index}`,
    phones: [`1380000${String(index).padStart(4, "0")}`],
    email: `company${index}@example.cn`,
    executives: [],
  };
}

describe("background session", () => {
  it("adds the first company", async () => {
    const state = await addCapture(activeCompanyWithTwoPhones);

    expect(state.captures).toEqual([activeCompanyWithTwoPhones]);
  });

  it("adds multiple companies", async () => {
    await addCapture(activeCompanyWithTwoPhones);
    const state = await addCapture(activeCompanyWithMatchingPhone);

    expect(state.captures.map((item) => item.id)).toEqual([
      activeCompanyWithTwoPhones.id,
      activeCompanyWithMatchingPhone.id,
    ]);
  });

  it("automatically generates the comparison after the second capture", async () => {
    await addCapture(activeCompanyWithTwoPhones);
    const state = await addCapture(activeCompanyWithMatchingPhone);

    expect(state.latestResult?.evidence.some((item) => item.kind === "exactPhone")).toBe(true);
    await expect(readHistory()).resolves.toHaveLength(1);
  });

  it("updates a duplicate company by id instead of appending", async () => {
    await addCapture(activeCompanyWithTwoPhones);
    const updated = { ...activeCompanyWithTwoPhones, status: "迁出", warnings: ["updated"] };
    const state = await addCapture(updated);

    expect(state.captures).toHaveLength(1);
    expect(state.captures[0]).toMatchObject({ status: "迁出", warnings: ["updated"] });
  });

  it("updates an existing capture when the same source URL yields a new id", async () => {
    await addCapture({ ...activeCompanyWithTwoPhones, id: "encoded-old-id" });
    const state = await addCapture({ ...activeCompanyWithTwoPhones, id: "entid-new-id" });

    expect(state.captures).toHaveLength(1);
    expect(state.captures[0].id).toBe("entid-new-id");
  });

  it("deduplicates captures by unified social credit code even when URL and id differ", async () => {
    await addCapture({ ...activeCompanyWithTwoPhones, creditCode: "91110000TEST00001X" });
    const state = await addCapture({
      ...activeCompanyWithTwoPhones,
      id: "new-entid",
      sourceUrl: "https://www.riskbird.com/ent/renamed.html?entid=new-entid",
      companyName: "曾用名有限公司",
      creditCode: "91110000TEST00001X",
    });

    expect(state.captures).toHaveLength(1);
    expect(state.captures[0].id).toBe("new-entid");
  });

  it("does not merge same-name companies with different credit codes and different source URLs", async () => {
    await addCapture({
      ...activeCompanyWithTwoPhones,
      id: "credit-company-1",
      sourceUrl: "https://www.riskbird.com/ent/credit-one.html?entid=credit-one",
      companyName: "同名示例有限公司",
      creditCode: "91110000TEST00001X",
      phones: ["13800001111"],
    });
    const state = await addCapture({
      ...activeCompanyWithTwoPhones,
      id: "credit-company-2",
      sourceUrl: "https://www.riskbird.com/ent/credit-two.html?entid=credit-two",
      companyName: "同名示例有限公司",
      creditCode: "91110000TEST00002X",
      phones: ["13800002222"],
    });

    expect(state.captures).toHaveLength(2);
    expect(state.captures.map((item) => item.creditCode)).toEqual(["91110000TEST00001X", "91110000TEST00002X"]);
  });

  it("keeps Riskbird and CICPA captures separately but consolidates the same subject for comparison", async () => {
    const riskbirdA = {
      ...activeCompanyWithTwoPhones,
      source: "riskbird" as const,
      creditCode: "USCC-DUAL-A",
      sourceUrl: "https://www.riskbird.com/ent/dual-a.html?entid=dual-a",
    };
    const cicpaA = {
      ...unrelatedCompany,
      id: "cicpa-dual-a",
      source: "cicpa" as const,
      companyName: riskbirdA.companyName,
      creditCode: "USCC-DUAL-A",
      sourceUrl: "https://zsk-cmis.cicpa.org.cn/companylibrarynew/company/librarypublic/company.html?orgid=dual-a",
      legalRepresentative: riskbirdA.legalRepresentative,
      status: riskbirdA.status,
      establishmentDate: riskbirdA.establishmentDate,
      phones: riskbirdA.phones,
      email: riskbirdA.email,
      emails: riskbirdA.emails,
      address: riskbirdA.address,
      executives: [],
    };
    const riskbirdB = {
      ...activeCompanyWithMatchingPhone,
      source: "riskbird" as const,
      creditCode: "USCC-DUAL-B",
      sourceUrl: "https://www.riskbird.com/ent/dual-b.html?entid=dual-b",
    };

    await addCapture(riskbirdA);
    const afterCicpa = await addCapture(cicpaA);
    expect(afterCicpa.captures.map((item) => item.source)).toEqual(["riskbird", "cicpa"]);
    expect(afterCicpa.latestResult).toBeNull();

    const state = await addCapture(riskbirdB);
    expect(state.captures).toHaveLength(3);
    expect(state.latestResult?.companies).toHaveLength(2);
    const mergedA = state.latestResult?.companies.find((item) => item.creditCode === "USCC-DUAL-A");
    expect(mergedA?.sourceSnapshots?.riskbird?.id).toBe(riskbirdA.id);
    expect(mergedA?.sourceSnapshots?.cicpa?.id).toBe("cicpa-dual-a");
    expect(state.latestResult?.evidence.some((item) => item.kind === "exactPhone" && item.crossSourceVerified)).toBe(true);
  });

  it("clears captures and resets the current comparison", async () => {
    await addCapture(activeCompanyWithTwoPhones);
    await addCapture(activeCompanyWithMatchingPhone);

    const state = await clearCaptures();

    expect(state.captures).toEqual([]);
    expect(state.latestResult).toBeNull();
    expect(state.history).toHaveLength(1);
  });

  it("generates a comparison and saves it to history", async () => {
    await addCapture(activeCompanyWithTwoPhones);
    await addCapture(activeCompanyWithMatchingPhone);

    const { result, record } = await generateComparison();

    expect(result.evidence.some((item) => item.kind === "exactPhone")).toBe(true);
    expect(record.result.id).toBe(result.id);
    await expect(readHistory()).resolves.toEqual([record]);
  });

  it("returns the current state with latest comparison and history", async () => {
    await addCapture(activeCompanyWithTwoPhones);
    await addCapture(activeCompanyWithMatchingPhone);
    await generateComparison();

    const state = await getCurrentState();

    expect(state.captures).toHaveLength(2);
    expect(state.latestResult?.evidence.length).toBeGreaterThan(0);
    expect(state.history).toHaveLength(1);
  });

  it("adds a soft warning after more than 10 companies", async () => {
    for (let index = 1; index <= 11; index += 1) {
      await addCapture(capture(index));
    }

    const { result } = await generateComparison();

    expect(result.warnings).toContain("已采集企业较多，建议分批比对以便复核");
  });
});
