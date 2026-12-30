import { describe, expect, it } from "vitest";
import { compareCompanies } from "../../src/shared/comparator";
import { consolidateCaptures } from "../../src/shared/sourceMerge";
import type { CompanyCapture } from "../../src/shared/types";
import { unrelatedCompany } from "../fixtures/companyData";

function company(id: string, overrides: Partial<CompanyCapture>): CompanyCapture {
  return {
    ...unrelatedCompany,
    id,
    companyName: `样例${id}有限公司`,
    shortName: `样例${id}`,
    creditCode: `USCC-${id}`,
    legalRepresentative: `法人${id}`,
    phones: [`1380000${id.slice(-4).padStart(4, "0")}`],
    email: `${id}@example.cn`,
    emails: [`${id}@example.cn`],
    address: `河南省郑州市金水区样例${id}路1号`,
    executives: [{ name: `负责人${id}`, role: "执行董事" }],
    shareholders: [`股东${id}`],
    ...overrides,
  };
}

describe("CICPA supplemental source merge and evidence", () => {
  it("merges dual source snapshots by USCC, preserves both raw snapshots and reports conflicts without overwriting", () => {
    const riskbird = company("A", {
      creditCode: "91410000DUALSOURCE01",
      legalRepresentative: "张三",
      phones: ["13800001111"],
      website: "https://www.a-example.cn",
    });
    const cicpa = company("cicpa-A", {
      source: "cicpa",
      creditCode: "91410000DUALSOURCE01",
      legalRepresentative: "李四",
      phones: ["13800001111", "0371-66668888"],
      website: "https://www.a-example.cn",
      address: riskbird.address,
      websiteRecords: [
        {
          website: "www.a-example.cn",
          domain: "a-example.cn",
          icpNumber: "豫ICP备12345678号-1",
          auditDate: "2025-01-01",
          rawText: "www.a-example.cn a-example.cn 豫ICP备12345678号-1",
          sourceSection: "中注协-网站备案",
        },
      ],
    });

    const merged = consolidateCaptures([riskbird, cicpa]);

    expect(merged).toHaveLength(1);
    expect(merged[0].sourceSnapshots?.riskbird?.legalRepresentative).toBe("张三");
    expect(merged[0].sourceSnapshots?.cicpa?.legalRepresentative).toBe("李四");
    expect(merged[0].phones).toEqual(["13800001111", "0371-66668888"]);
    expect(merged[0].websiteRecords?.[0]?.icpNumber).toBe("豫ICP备12345678号-1");
    expect(merged[0].sourceConflicts).toEqual([
      {
        field: "legalRepresentative",
        label: "法定代表人",
        leftSource: "riskbird",
        leftValue: "张三",
        rightSource: "cicpa",
        rightValue: "李四",
      },
    ]);
    expect(merged[0].warnings.join("；")).toContain("双源快照存在字段冲突");
  });

  it("deduplicates the same phone fact across two sources and marks cross-source corroboration without extra risk", () => {
    const riskA = company("A", {
      creditCode: "USCC-A",
      phones: ["13800001111"],
      address: "北京市朝阳区甲街11号院1号楼101室",
      email: "a@a-example.cn",
      emails: ["a@a-example.cn"],
    });
    const riskB = company("B", {
      creditCode: "USCC-B",
      phones: ["13800001111"],
      address: "广东省深圳市南山区乙路22号2栋202室",
      email: "b@b-example.cn",
      emails: ["b@b-example.cn"],
    });
    const cicpaA = company("cicpa-A", {
      source: "cicpa",
      creditCode: "USCC-A",
      phones: ["13800001111"],
      legalRepresentative: riskA.legalRepresentative,
      address: riskA.address,
      email: riskA.email,
      emails: riskA.emails,
    });
    const cicpaB = company("cicpa-B", {
      source: "cicpa",
      creditCode: "USCC-B",
      phones: ["13800001111"],
      legalRepresentative: riskB.legalRepresentative,
      address: riskB.address,
      email: riskB.email,
      emails: riskB.emails,
    });

    const result = compareCompanies([riskA, cicpaA, riskB, cicpaB], 12000);
    const phoneEvidences = result.evidence.filter((item) => item.kind === "exactPhone");

    expect(result.companies).toHaveLength(2);
    expect(phoneEvidences).toHaveLength(1);
    expect(phoneEvidences[0].crossSourceVerified).toBe(true);
    expect(phoneEvidences[0].sourceRefs?.map((ref) => ref.source).sort()).toEqual(["cicpa", "cicpa", "riskbird", "riskbird"]);
    expect(result.pairAssessments?.[0]).toMatchObject({
      strongHits: 1,
      suspiciousHits: 0,
      riskLevel: "medium",
    });
  });

  it("uses CICPA website/ICP records for B08 without treating different domains as the same website", () => {
    const first = company("A", {
      source: "cicpa",
      website: null,
      websiteRecords: [
        {
          website: "www.first-site.cn",
          domain: "first-site.cn",
          icpNumber: "豫ICP备12345678号-1",
          auditDate: "2025-01-01",
          rawText: "www.first-site.cn first-site.cn 豫ICP备12345678号-1",
          sourceSection: "中注协-网站备案",
        },
      ],
    });
    const second = company("B", {
      source: "cicpa",
      website: null,
      websiteRecords: [
        {
          website: "www.second-site.cn",
          domain: "second-site.cn",
          icpNumber: "豫ICP备12345678号-1",
          auditDate: "2025-01-01",
          rawText: "www.second-site.cn second-site.cn 豫ICP备12345678号-1",
          sourceSection: "中注协-网站备案",
        },
      ],
    });

    const result = compareCompanies([first, second], 12001);
    const hit = result.evidence.find((item) => item.kind === "commonWebsite");

    expect(hit?.ruleId).toBe("B08");
    expect(hit?.fieldLabel).toContain("ICP");
    expect(hit?.strength).toBe("suspicious");
    expect(hit?.sourceRefs?.every((ref) => ref.source === "cicpa")).toBe(true);
  });
});
