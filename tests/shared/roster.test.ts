import { describe, expect, it } from "vitest";
import { buildPeopleRoster } from "../../src/shared/roster";
import type { CompanyCapture } from "../../src/shared/types";
import { unrelatedCompany } from "../fixtures/companyData";

function company(id: string, overrides: Partial<CompanyCapture>): CompanyCapture {
  return {
    ...unrelatedCompany,
    id,
    companyName: `样例${id}有限公司`,
    shortName: `样例${id}`,
    executives: [],
    shareholders: [],
    ...overrides,
  };
}

describe("people and shareholder roster", () => {
  it("aggregates current and historical legal representatives, shareholders, executives, controllers and branch managers", () => {
    const first = company("A", {
      legalRepresentative: "张三",
      shareholderDetails: [
        {
          name: "王五",
          entityType: "natural",
          ratio: 60,
          ratioText: "60.00%",
          subscribedAmount: null,
          subscribedDate: null,
          paidAmount: null,
          paidDate: null,
          benefitRatio: null,
          sourceSection: "中注协-股东信息",
        },
      ],
      executives: [{ name: "张三", role: "执行董事" }],
      actualControllers: [{ name: "赵六", kind: "自然人", benefitRatio: 60, votingRatio: 60, sourceSection: "实际控制人" }],
      beneficialOwners: [{ name: "钱七", benefitType: "直接持股", benefitRatio: 10, roleType: "董事", identification: null, sourceSection: "受益所有人" }],
      branches: [{ name: "样例A有限公司第一分公司", manager: "孙八", establishmentDate: null, status: "注销" }],
      personnelChanges: [
        {
          date: "2024-01-01",
          item: "主要人员变更",
          role: "主要人员",
          before: "周九",
          after: "吴十",
          joined: ["吴十"],
          left: ["周九"],
        },
      ],
      source: "cicpa",
    });
    const second = company("B", {
      legalRepresentative: "张三",
      executives: [{ name: "张三", role: "董事长" }],
    });

    const rows = buildPeopleRoster([first, second]);
    const shared = rows.filter((row) => row.name === "张三");
    expect(shared).toHaveLength(2);
    expect(shared.every((row) => row.crossCompany)).toBe(true);
    expect(shared.find((row) => row.companyName === "样例A有限公司")?.roles).toEqual(
      expect.arrayContaining(["法定代表人", "执行董事"]),
    );
    expect(rows.find((row) => row.name === "王五")).toMatchObject({
      roles: ["股东"],
      ratioText: "60.00%",
      entityType: "个人",
      scopeText: "当前",
    });
    expect(rows.find((row) => row.name === "赵六")?.roles).toEqual(["实际控制人"]);
    expect(rows.find((row) => row.name === "钱七")?.roles).toEqual(["受益所有人"]);
    expect(rows.find((row) => row.name === "孙八")?.roles[0]).toContain("分支机构负责人");
    expect(rows.find((row) => row.name === "周九")).toMatchObject({ scopeText: "历史" });
    expect(rows.find((row) => row.name === "吴十")).toMatchObject({ scopeText: "历史" });
    expect(rows.find((row) => row.name === "王五")?.sourceText).toContain("中注协企业数据库");
  });
});
