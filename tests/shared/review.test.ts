import { buildCopyConclusionText } from "../../src/shared/conclusion";
import { compareCompanies } from "../../src/shared/comparator";
import { recomputeResultWithReviews } from "../../src/shared/review";
import { activeCompanyWithMatchingPhone, activeCompanyWithTwoPhones } from "../fixtures/companyData";

describe("manual review exclusion", () => {
  it("excludes evidence from risk, pair assessment, copy text and recalculates the result", () => {
    const result = compareCompanies([
      { ...activeCompanyWithTwoPhones, phones: ["13800138000", "021-58961234"] },
      activeCompanyWithMatchingPhone,
    ], 9000);
    expect(result.evidence.length).toBeGreaterThan(0);
    const beforeRisk = result.riskLevel;

    for (const item of result.evidence) {
      item.reviewStatus = "excluded";
      item.exclusionReason = "人工核实后排除";
    }
    const recomputed = recomputeResultWithReviews(result);

    expect(beforeRisk).not.toBe("none");
    expect(recomputed.riskLevel).toBe("none");
    expect(recomputed.summary).toContain("未发现明显关联");
    expect(recomputed.evidence.every((item) => item.reviewStatus === "excluded")).toBe(true);
    expect(recomputed.pairAssessments?.[0].riskLevel).toBe("none");
    const copy = buildCopyConclusionText(recomputed);
    expect(copy).toContain("已排除");
    expect(copy).toContain("不代表法定关联");
  });
});
