import { buildRoleIntervals, formatRoleInterval } from "../../src/shared/roleTimeline";
import type { CompanyCapture } from "../../src/shared/types";
import { unrelatedCompany } from "../fixtures/companyData";
import { companyBWithUnknownSupervisorStart } from "../fixtures/historicalRoleData";

describe("role timeline", () => {
  it("builds historical role intervals with join, exit, rejoin and ongoing snapshot roles", () => {
    const company: CompanyCapture = {
      ...unrelatedCompany,
      legalRepresentative: "丁",
      shareholders: [],
      executives: [{ name: "丙", role: "财务负责人" }],
      personnelChanges: [
        { date: "2020-01-01", item: "财务负责人", role: "财务负责人", before: "", after: "甲 [新增]", joined: ["甲"], left: [] },
        { date: "2022-01-01", item: "财务负责人", role: "财务负责人", before: "甲 [退出]", after: "乙 [新增]", joined: ["乙"], left: ["甲"] },
        { date: "2023-01-01", item: "财务负责人", role: "财务负责人", before: "乙 [退出]", after: "甲 [新增]", joined: ["甲"], left: ["乙"] },
        { date: "2024-06-10", item: "财务负责人", role: "财务负责人", before: "甲 [退出]", after: "丙 [新增]", joined: ["丙"], left: ["甲"] },
      ],
    };

    const intervals = buildRoleIntervals(company);
    const jiaFinance = intervals
      .filter((interval) => interval.personKey === "甲" && interval.roleLabel === "财务负责人")
      .map((interval) => ({ start: interval.startDate, end: interval.endDate }));

    expect(jiaFinance).toEqual([
      { start: "2020-01-01", end: "2022-01-01" },
      { start: "2023-01-01", end: "2024-06-10" },
    ]);
    expect(intervals.find((interval) => interval.personKey === "丙" && interval.roleLabel === "财务负责人")).toMatchObject({
      startDate: "2024-06-10",
      endDate: null,
    });
  });

  it("records unknown start for a person who only appears as leaving in the earliest change", () => {
    const company: CompanyCapture = {
      ...unrelatedCompany,
      legalRepresentative: "乙",
      shareholders: [],
      executives: [{ name: "乙", role: "董事" }],
      personnelChanges: [
        { date: "2024-06-10", item: "财务负责人", role: "财务负责人", before: "甲 [退出]", after: "乙 [新增]", joined: ["乙"], left: ["甲"] },
      ],
    };

    const jia = buildRoleIntervals(company).find((interval) => interval.personKey === "甲" && interval.roleLabel === "财务负责人");

    expect(jia).toMatchObject({ startDate: null, endDate: "2024-06-10" });
    expect(jia ? formatRoleInterval(jia) : "").toBe("财务负责人（起始未公示 至 2024-06-10）");
  });

  it("keeps a current supervisor with no disclosed start date as ongoing with unknown start", () => {
    const jia = buildRoleIntervals(companyBWithUnknownSupervisorStart).find(
      (interval) => interval.personKey === "甲" && interval.roleLabel === "监事",
    );

    expect(jia).toMatchObject({ startDate: null, endDate: null, roleLabel: "监事" });
  });

  it("reconstructs historical shareholder intervals from shareholderChanges", () => {
    const company: CompanyCapture = {
      ...unrelatedCompany,
      legalRepresentative: "乙",
      executives: [],
      shareholders: ["乙"],
      personnelChanges: [],
      shareholderChanges: [
        { date: "2020-01-01", item: "股东出资变更", before: "", after: "投资方: 甲 [新增]", joined: ["甲"], left: [] },
        { date: "2024-06-10", item: "股东出资变更", before: "投资方: 甲 [退出]", after: "投资方: 乙 [新增]", joined: ["乙"], left: ["甲"] },
      ],
    };
    const jia = buildRoleIntervals(company).find((interval) => interval.personKey === "甲" && interval.roleLabel === "股东");

    expect(jia).toMatchObject({ startDate: "2020-01-01", endDate: "2024-06-10" });
  });
});
