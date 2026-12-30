import { buildComparisonConclusion, buildCopyConclusionText } from "../../src/shared/conclusion";
import { compareCompanies } from "../../src/shared/comparator";
import { buildPairAssessments } from "../../src/shared/v2Rules";
import type { CompanyCapture, EvidenceItem, EvidenceKind, EvidenceStrength, RiskLevel } from "../../src/shared/types";
import { activeCompanyWithTwoPhones, cancelledCompanyWithCancellationDate, unrelatedCompany } from "../fixtures/companyData";
import { companyAWithHistoricalCfo, companyBWithCurrentSupervisor } from "../fixtures/historicalRoleData";

function evidence(
  kind: EvidenceKind,
  strength: EvidenceStrength,
  riskLevel: RiskLevel = strength === "strong" || strength === "statusAttention" ? "high" : "low",
): EvidenceItem {
  return {
    id: `${kind}-${strength}`,
    kind,
    strength,
    riskLevel,
    companyIds: ["a", "b"],
    companyNames: ["A", "B"],
    fieldLabel: kind,
    matchedValue: "matched",
    originalValues: ["matched", "matched"],
    normalizedValues: ["matched"],
    description: "Matched test evidence",
  };
}

function conclusion(items: EvidenceItem[], companies: CompanyCapture[] = [activeCompanyWithTwoPhones, unrelatedCompany]) {
  return buildComparisonConclusion(companies, items);
}

function capturedCompany(overrides: Partial<CompanyCapture>): CompanyCapture {
  const id = overrides.id ?? unrelatedCompany.id;
  const email = overrides.email ?? `${id}@example.cn`;
  const phoneSuffix = [...id]
    .reduce((total, char) => total + char.charCodeAt(0), 0)
    .toString()
    .padStart(4, "0")
    .slice(-4);
  return {
    ...unrelatedCompany,
    id,
    companyName: overrides.companyName ?? unrelatedCompany.companyName,
    shortName: overrides.shortName ?? unrelatedCompany.shortName,
    legalRepresentative: overrides.legalRepresentative ?? unrelatedCompany.legalRepresentative,
    address: overrides.address ?? `${id}测试地址`,
    phones: [...(overrides.phones ?? [`1380000${phoneSuffix}`])],
    email,
    emails: [...(overrides.emails ?? [email])],
    shareholders: [...(overrides.shareholders ?? [])],
    executives: [...(overrides.executives ?? [])],
  };
}

describe("buildComparisonConclusion", () => {
  it("marks multiple strong hits as high risk", () => {
    expect(
      conclusion([evidence("exactPhone", "strong"), evidence("samePersonName", "strong")]).riskLevel,
    ).toBe("high");
  });

  it("does not let high-attention status upgrade a single strong hit", () => {
    const items = [evidence("exactPhone", "strong"), evidence("statusAttention", "statusAttention")];
    const result = conclusion(items);
    expect(result.riskLevel).toBe("medium");
    expect(result.summary).toContain("1项高关注状态");
    const assessments = buildPairAssessments(
      [capturedCompany({ id: "a" }), capturedCompany({ id: "b" })],
      items,
    );
    expect(assessments[0].riskLevel).toBe("medium");
    expect(assessments[0].highAttention).toBe(1);
  });

  it("keeps different company pairs independent instead of summing their strong facts", () => {
    const companies = ["a", "b", "c", "d"].map((id) =>
      capturedCompany({ id, companyName: `公司${id}`, shortName: `公司${id}` }),
    );
    const ab = {
      ...evidence("exactPhone", "strong"),
      id: "ab-phone",
      matchedValue: "13800001111",
      companyIds: ["a", "b"],
      companyNames: ["公司a", "公司b"],
    };
    const cd = {
      ...evidence("samePersonName", "strong"),
      id: "cd-person",
      matchedValue: "李四",
      companyIds: ["c", "d"],
      companyNames: ["公司c", "公司d"],
    };

    const result = conclusion([ab, cd], companies);
    expect(result.riskLevel).toBe("medium");
    expect(result.summary).toContain("发现2项强关联");

    const assessments = buildPairAssessments(companies, [ab, cd]);
    const pairAB = assessments.find((pair) => pair.companyIds.join("|") === "a|b");
    const pairCD = assessments.find((pair) => pair.companyIds.join("|") === "c|d");
    expect(pairAB?.riskLevel).toBe("medium");
    expect(pairCD?.riskLevel).toBe("medium");
  });

  it("counts the same person across multiple roles as one strong fact", () => {
    const items = [
      { ...evidence("legalRepresentative", "strong"), id: "legal-person", matchedValue: "张三" },
      { ...evidence("samePersonName", "strong"), id: "same-person", matchedValue: "张三" },
    ];
    const result = conclusion(items);
    expect(result.riskLevel).toBe("medium");
    expect(result.summary).toContain("发现1项强关联");

    const assessments = buildPairAssessments(
      [capturedCompany({ id: "a" }), capturedCompany({ id: "b" })],
      items,
    );
    expect(assessments[0].strongHits).toBe(1);
    expect(assessments[0].riskLevel).toBe("medium");
  });

  it("counts the same phone from multiple sources as one strong fact", () => {
    const items = [
      { ...evidence("exactPhone", "strong"), id: "phone-source-1", matchedValue: "13800001111" },
      { ...evidence("exactPhone", "strong"), id: "phone-source-2", matchedValue: "138-0000-1111" },
    ];
    const result = conclusion(items);
    expect(result.riskLevel).toBe("medium");
    expect(result.summary).toContain("发现1项强关联");

    const assessments = buildPairAssessments(
      [capturedCompany({ id: "a" }), capturedCompany({ id: "b" })],
      items,
    );
    expect(assessments[0].strongHits).toBe(1);
    expect(assessments[0].riskLevel).toBe("medium");
  });

  it("does not let derived auxiliary evidence determine association risk on its own", () => {
    const items = [
      { ...evidence("commonBusinessScope", "suspicious"), id: "aux-scope", matchedValue: "供应链管理" },
      { ...evidence("commonPersonnelTeam", "suspicious"), id: "aux-team", matchedValue: "张三、李四" },
    ];
    const result = conclusion(items);
    expect(result.riskLevel).toBe("none");
    expect(result.summary).toBe("未发现明显关联");

    const assessments = buildPairAssessments(
      [capturedCompany({ id: "a" }), capturedCompany({ id: "b" })],
      items,
    );
    expect(assessments[0].strongHits).toBe(0);
    expect(assessments[0].suspiciousHits).toBe(0);
    expect(assessments[0].riskLevel).toBe("none");
  });

  it("marks a personnel strong hit combined with an address hit as high risk", () => {
    expect(
      conclusion([evidence("samePersonName", "strong"), evidence("addressSimilarity", "suspicious")]).riskLevel,
    ).toBe("high");
  });

  it("marks one strong hit as medium risk", () => {
    expect(conclusion([evidence("exactPhone", "strong")]).riskLevel).toBe("medium");
  });

  it("marks multiple suspicious hits as medium risk", () => {
    expect(
      conclusion([evidence("phoneTail", "suspicious"), evidence("emailDomain", "suspicious")]).riskLevel,
    ).toBe("medium");
  });

  it("marks one suspicious hit as low risk", () => {
    expect(conclusion([evidence("phoneTail", "suspicious")]).riskLevel).toBe("low");
  });

  it("marks no hits as no obvious affiliation", () => {
    const result = conclusion([]);

    expect(result.riskLevel).toBe("none");
    expect(result.conclusion).toContain("未发现明显关联");
  });

  it("keeps high-attention status separate from association risk when no association clue exists", () => {
    const result = conclusion([evidence("statusAttention", "statusAttention")]);

    expect(result.riskLevel).toBe("none");
    expect(result.summary).toContain("高关注状态");
    expect(result.conclusion).toContain("企业状态高关注事项");
  });

  it("highlights missing module coverage when no association clue is found", () => {
    const incomplete = {
      ...capturedCompany({ id: "a" }),
      moduleStatus: {
        biddingRecords: {
          state: "partial" as const,
          expected: 179,
          collected: 10,
          pages: 18,
          visitedPages: 1,
          retryable: true,
        },
      },
    };
    const result = conclusion([], [incomplete, capturedCompany({ id: "b" })]);

    expect(result.riskLevel).toBe("none");
    expect(result.summary).toContain("存在采集缺口");
    expect(result.summary).toContain("不能排除关联");
    expect(result.conclusion).toContain("不能据此排除关联");
    expect(result.warnings.join(" ")).toContain("招投标");
    expect(result.warnings.join(" ")).toContain("10/179");
  });

  it("includes follow-up audit checks in the conclusion text", () => {
    const result = conclusion([evidence("exactPhone", "strong")]);

    expect(result.conclusion).toContain("建议");
    expect(result.conclusion).toContain("进一步核查");
  });

  it("deduplicates repeated legal representative facts and lists short company names", () => {
    const result = compareCompanies([
      capturedCompany({ id: "a", companyName: "河南木虫公寓管理有限公司", shortName: "木虫", legalRepresentative: "李剑波" }),
      capturedCompany({ id: "b", companyName: "河南省维莱康商贸有限公司", shortName: "维莱康", legalRepresentative: "李剑波" }),
      capturedCompany({ id: "c", companyName: "河南省豪佳商贸有限公司", shortName: "豪佳", legalRepresentative: "李剑波" }),
    ]);

    expect(result.conclusion.match(/法定代表人/g)).toHaveLength(1);
    expect(result.conclusion).toContain("木虫、维莱康、豪佳");
    expect(result.conclusion).toContain("李剑波");
  });

  it("lists short company names in phone match facts", () => {
    const result = compareCompanies([
      capturedCompany({ id: "a", companyName: "河南木虫公寓管理有限公司", shortName: "木虫", phones: ["13353787886"] }),
      capturedCompany({ id: "b", companyName: "开封邦健医疗设备有限公司", shortName: "邦健医疗", phones: ["13353787886"] }),
    ]);

    expect(result.conclusion).toContain("联系电话：木虫、邦健医疗");
    expect(result.conclusion).toContain("13353787886");
  });

  it("includes cancellation date in status attention facts", () => {
    const result = compareCompanies([cancelledCompanyWithCancellationDate, unrelatedCompany]);

    expect(result.conclusion).toContain("企业状态：锦瑞贸易已于2024年03月15日注销");
    expect(result.conclusion).not.toContain("锦瑞贸易存在注销状态");
  });

  it("includes historical overlap facts in the conclusion and copy text", () => {
    const result = compareCompanies([companyAWithHistoricalCfo, companyBWithCurrentSupervisor], 3000);

    expect(result.conclusion).toContain("历史同期任职");
    expect(result.conclusion).toContain("2021-05-01");
    const copy = buildCopyConclusionText(result);
    expect(copy).toContain("历史同期任职");
    expect(copy).toContain("甲");
    expect(copy).toContain("2024-06-10");
  });
});
