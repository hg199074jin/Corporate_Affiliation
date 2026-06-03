import * as XLSX from "xlsx";
import { buildCopyConclusionText } from "../../src/shared/conclusion";
import { buildComparisonWorkbook } from "../../src/shared/excel";
import { compareCompanies } from "../../src/shared/comparator";
import {
  activeCompanyWithMatchingPhone,
  activeCompanyWithTwoPhones,
  cancelledCompanyWithCancellationDate,
} from "../fixtures/companyData";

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

    expect(workbook.SheetNames).toEqual(["比对结论", "证据明细", "原始采集数据"]);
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
    expect(judgmentTypes.some((value) => value === "高度关注")).toBe(true);
    expect(judgmentTypes.every((value) => /^(强命中|疑似命中|高度关注|字段缺失|未命中)$/.test(value))).toBe(true);
  });

  it("uses long table structure for evidence detail across companies", () => {
    const evidenceRows = rows("证据明细");

    expect(evidenceRows.some((row) => row["比对字段"] === "联系电话")).toBe(true);
  });

  it("preserves phone lists joined with Chinese delimiter", () => {
    const rawRows = rows("原始采集数据");

    expect(rawRows[0]["联系电话列表"]).toBe(activeCompanyWithTwoPhones.phones.join("、"));
  });

  it("includes high-attention status evidence in 高度关注事项", () => {
    const conclusionRows = rows("比对结论");
    const evidenceRows = rows("证据明细");

    expect(String(conclusionRows[0]["高度关注事项"])).toContain("注销");
    expect(evidenceRows.some((row) => row["比对字段"] === "企业状态")).toBe(true);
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
