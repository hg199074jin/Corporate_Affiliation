import * as XLSX from "xlsx";
import { buildCopyConclusionText } from "../../src/shared/conclusion";
import { buildComparisonWorkbook } from "../../src/shared/excel";
import { compareCompanies } from "../../src/shared/comparator";
import {
  activeCompanyWithMatchingPhone,
  activeCompanyWithTwoPhones,
  cancelledCompanyWithCancellationDate,
} from "../fixtures/companyData";
import { companyAWithHistoricalCfo, companyBWithCurrentSupervisor } from "../fixtures/historicalRoleData";

const result = compareCompanies([
  activeCompanyWithTwoPhones,
  activeCompanyWithMatchingPhone,
  cancelledCompanyWithCancellationDate,
], 1000);

function rows(sheetName: string): Record<string, unknown>[] {
  const workbook = buildComparisonWorkbook(result);
  return XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: "" });
}

describe("Excel export", () => {
  it("builds workbook with audit workpaper sheets", () => {
    const workbook = buildComparisonWorkbook(result);

    expect(workbook.SheetNames).toEqual([
      "比对结论",
      "证据明细",
      "原始采集数据",
      "人员与股东清单",
      "企业对评分",
      "规则与覆盖",
    ]);
  });

  it("aligns 比对结论 fields with the spec", () => {
    const conclusionRows = rows("比对结论");

    expect(conclusionRows[0]).toHaveProperty("已采集企业数量");
    expect(conclusionRows[0]).toHaveProperty("涉及企业名称列表");
    expect(conclusionRows[0]).toHaveProperty("整体判断");
    expect(conclusionRows[0]).toHaveProperty("风险等级");
    expect(conclusionRows[0]).toHaveProperty("命中摘要");
    expect(conclusionRows[0]).toHaveProperty("高度关注事项");
    expect(conclusionRows[0]).toHaveProperty("采集时间");
    expect(conclusionRows[0]).toHaveProperty("来源网址");
  });

  it("aligns 证据明细 fields with the spec", () => {
    const evidenceRows = rows("证据明细");

    expect(evidenceRows[0]).toHaveProperty("比对字段");
    expect(evidenceRows[0]).toHaveProperty("涉及企业");
    expect(evidenceRows[0]).toHaveProperty("字段值");
    expect(evidenceRows[0]).toHaveProperty("命中对象");
    expect(evidenceRows[0]).toHaveProperty("判断类型");
    expect(evidenceRows[0]).toHaveProperty("命中说明");
    expect(evidenceRows[0]).toHaveProperty("来源页面");
  });

  it("emits judgment type in spec vocabulary (强命中/疑似命中/高度关注/字段缺失)", () => {
    const evidenceRows = rows("证据明细");
    const judgmentTypes = evidenceRows.map((row) => String(row["判断类型"]));

    expect(judgmentTypes.some((value) => value === "强命中")).toBe(true);
    expect(judgmentTypes.some((value) => value === "未命中")).toBe(true);
    expect(judgmentTypes.some((value) => value === "高度关注")).toBe(true);
    expect(judgmentTypes.every((value) => /^(强命中|疑似命中|高度关注|字段缺失|未命中)$/.test(value))).toBe(true);
  });

  it("maps each evidence row source page to the matching company URL", () => {
    const evidenceRows = rows("证据明细");
    const firstRow = evidenceRows.find(
      (row) => row["比对字段"] === "联系电话" && row["涉及企业"] === activeCompanyWithTwoPhones.companyName,
    );
    const secondRow = evidenceRows.find(
      (row) => row["比对字段"] === "联系电话" && row["涉及企业"] === activeCompanyWithMatchingPhone.companyName,
    );

    expect(firstRow?.["来源页面"]).toBe(activeCompanyWithTwoPhones.sourceUrl);
    expect(secondRow?.["来源页面"]).toBe(activeCompanyWithMatchingPhone.sourceUrl);
  });

  it("emits 未命中 and 字段缺失 rows for uncompared and missing fields", () => {
    const sparse = {
      ...activeCompanyWithTwoPhones,
      id: "company-sparse",
      companyName: "缺失字段测试有限公司",
      shortName: "缺失测试",
      legalRepresentative: null,
      address: null,
      phones: [],
      email: null,
      emails: [],
      executives: [],
      shareholders: [],
    };
    const workbook = buildComparisonWorkbook(compareCompanies([sparse, cancelledCompanyWithCancellationDate], 2000));
    const evidenceRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets["证据明细"], { defval: "" });
    const sparseRows = evidenceRows.filter((row) => row["涉及企业"] === sparse.companyName);
    const missingRow = sparseRows.find((row) => row["比对字段"] === "注册地址");

    expect(missingRow?.["判断类型"]).toBe("字段缺失");
    expect(missingRow?.["来源页面"]).toBe(sparse.sourceUrl);
    expect(sparseRows.some((row) => row["判断类型"] === "未命中")).toBe(true);
  });

  it("exports historical overlap evidence rows and personnel change summaries", () => {
    const histResult = compareCompanies([companyAWithHistoricalCfo, companyBWithCurrentSupervisor], 4000);
    const workbook = buildComparisonWorkbook(histResult);
    const evidenceRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets["证据明细"], { defval: "" });
    const hitRow = evidenceRows.find((row) => row["比对字段"] === "历史同期任职");

    expect(hitRow).toBeDefined();
    expect(hitRow?.["判断类型"]).toBe("强命中");
    expect(hitRow?.["来源页面"]).toBe(companyAWithHistoricalCfo.sourceUrl);
    expect(String(hitRow?.["命中说明"])).toContain("监事");

    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets["原始采集数据"], { defval: "" });
    const rawA = rawRows.find((row) => row["企业名称"] === companyAWithHistoricalCfo.companyName);
    expect(String(rawA?.["历史人员变更"])).toContain("财务负责人");
    expect(String(rawA?.["历史人员变更"])).toContain("甲");

    const misleadingNotHits = evidenceRows.filter(
      (row) =>
        row["比对字段"] === "人员/股东" &&
        row["判断类型"] === "未命中" &&
        (row["涉及企业"] === companyAWithHistoricalCfo.companyName ||
          row["涉及企业"] === companyBWithCurrentSupervisor.companyName),
    );
    expect(misleadingNotHits).toHaveLength(0);
  });

  it("uses long table structure for evidence detail across companies", () => {
    const evidenceRows = rows("证据明细");

    expect(evidenceRows.some((row) => row["比对字段"] === "联系电话")).toBe(true);
  });

  it("preserves phone lists joined with Chinese delimiter", () => {
    const rawRows = rows("原始采集数据");

    expect(rawRows[0]["联系电话列表"]).toBe(activeCompanyWithTwoPhones.phones.join("、"));
    expect(rawRows[0]["成立日期"]).toBe(activeCompanyWithTwoPhones.establishmentDate);
  });

  it("includes high-attention status evidence in 高度关注事项", () => {
    const conclusionRows = rows("比对结论");
    const evidenceRows = rows("证据明细");

    expect(String(conclusionRows[0]["高度关注事项"])).toContain("注销");
    expect(evidenceRows.some((row) => row["比对字段"] === "企业状态")).toBe(true);
  });

  it("exports module coverage state, page counts, retryability and time range", () => {
    const resultWithCoverage = {
      ...result,
      companies: result.companies.map((company, index) =>
        index === 0
          ? {
              ...company,
              moduleStatus: {
                biddingRecords: {
                  state: "partial" as const,
                  expected: 179,
                  collected: 10,
                  pages: 18,
                  visitedPages: 1,
                  timeRange: { start: "2024-01-01", end: "2024-12-31" },
                  retryable: true,
                },
              },
            }
          : company,
      ),
    };
    const workbook = buildComparisonWorkbook(resultWithCoverage);
    const coverageRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets["规则与覆盖"],
      { defval: "" },
    );
    const row = coverageRows.find((item) => item["模块标识"] === "biddingRecords");

    expect(row).toMatchObject({
      模块: "招投标",
      状态: "partial",
      状态说明: "部分采集",
      预计条数: 179,
      已采条数: 10,
      总页数: 18,
      已访问页数: 1,
      时间范围: "2024-01-01至2024-12-31",
      可重试: "是",
    });
  });
});

describe("copy conclusion text", () => {
  it("includes scope, matched facts, high-attention statuses, and recommended checks", () => {
    const text = buildCopyConclusionText(result);

    expect(text).toContain("比对范围");
    expect(text).toContain("匹配事实");
    expect(text).toContain("高关注状态");
    expect(text).toContain("建议进一步核查");
  });
});
