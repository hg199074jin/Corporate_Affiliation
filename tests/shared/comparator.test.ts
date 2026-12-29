import { compareCompanies } from "../../src/shared/comparator";
import type { CompanyCapture, EvidenceItem } from "../../src/shared/types";
import {
  activeCompanyWithMatchingPhone,
  activeCompanyWithTwoPhones,
  cancelledCompanyWithCancellationDate,
  unrelatedCompany,
} from "../fixtures/companyData";
import {
  companyAWithHistoricalCfo,
  companyBWithCurrentSupervisor,
  companyBWithLateSupervisor,
  companyBWithUnknownSupervisorStart,
} from "../fixtures/historicalRoleData";

function company(overrides: Partial<CompanyCapture>): CompanyCapture {
  const capture = {
    ...unrelatedCompany,
    id: overrides.id ?? `company-${Math.random()}`,
    companyName: overrides.companyName ?? unrelatedCompany.companyName,
    shortName: overrides.shortName ?? unrelatedCompany.shortName,
    phones: [...(overrides.phones ?? unrelatedCompany.phones)],
    executives: [...(overrides.executives ?? unrelatedCompany.executives)],
    ...overrides,
  };

  return {
    ...capture,
    emails: [...(overrides.emails ?? (overrides.email ? [overrides.email] : capture.emails))],
    shareholders: [...(overrides.shareholders ?? capture.shareholders)],
  };
}

function findEvidence(result: ReturnType<typeof compareCompanies>, kind: EvidenceItem["kind"]) {
  return result.evidence.find((item) => item.kind === kind);
}

describe("compareCompanies", () => {
  it("treats exact legal representative matches as strong evidence", () => {
    const result = compareCompanies([
      company({ id: "a", companyName: "A", legalRepresentative: "陈明" }),
      company({ id: "b", companyName: "B", legalRepresentative: " 陈 明 " }),
    ]);

    expect(findEvidence(result, "legalRepresentative")).toMatchObject({
      strength: "strong",
      companyIds: ["a", "b"],
      matchedValue: "陈明",
    });
  });

  it("treats any exact phone match across phone lists as strong evidence", () => {
    const result = compareCompanies([activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone]);

    expect(findEvidence(result, "exactPhone")).toMatchObject({
      strength: "strong",
      normalizedValues: ["13800138000"],
    });
  });

  it("treats visible phone tail matches as suspicious evidence", () => {
    const result = compareCompanies([
      company({ id: "a", companyName: "A", phones: ["021-5896-1234"] }),
      company({ id: "b", companyName: "B", phones: ["010-0000-1234"] }),
    ]);

    expect(findEvidence(result, "phoneTail")).toMatchObject({
      strength: "suspicious",
      matchedValue: "1234",
    });
  });

  it("treats exact email matches as strong evidence", () => {
    const result = compareCompanies([
      company({ id: "a", companyName: "A", email: "Finance@Example.cn" }),
      company({ id: "b", companyName: "B", email: " finance@example.cn " }),
    ]);

    expect(findEvidence(result, "exactEmail")).toMatchObject({
      strength: "strong",
      matchedValue: "finance@example.cn",
    });
  });

  it("ignores shared public email domains when mailboxes differ", () => {
    const result = compareCompanies([
      company({
        id: "a",
        companyName: "A",
        email: "contact@qq.com",
        emails: ["contact@qq.com", "finance@163.com", "ops@gmail.com"],
      }),
      company({
        id: "b",
        companyName: "B",
        email: "billing@qq.com",
        emails: ["billing@qq.com", "service@163.com", "sales@gmail.com"],
      }),
    ]);

    expect(findEvidence(result, "emailDomain")).toBeUndefined();
    expect(result.evidence.map((item) => item.kind)).not.toContain("emailDomain");
  });

  it("treats shared custom email domains with different mailboxes as suspicious evidence", () => {
    const result = compareCompanies([
      company({
        id: "a",
        companyName: "A",
        email: "contact@yunhedata.cn",
        emails: ["contact@yunhedata.cn", "finance@yunhe-ai.com"],
      }),
      company({
        id: "b",
        companyName: "B",
        email: "service@yunhedata.cn",
        emails: ["service@yunhedata.cn", "billing@yunhe-ai.com"],
      }),
    ]);

    const domainHits = result.evidence.filter((item) => item.kind === "emailDomain");
    expect(domainHits.map((item) => item.matchedValue)).toEqual(["yunhedata.cn", "yunhe-ai.com"]);
    expect(domainHits.every((item) => item.strength === "suspicious")).toBe(true);
    expect(result.evidence.map((item) => item.fieldLabel)).toContain("邮箱域名");
  });

  it("keeps an exact same public-domain mailbox as a strong hit without domain evidence", () => {
    const result = compareCompanies([
      company({ id: "a", companyName: "A", email: "shared@qq.com", emails: ["shared@qq.com"] }),
      company({ id: "b", companyName: "B", email: "shared@qq.com", emails: ["shared@qq.com"] }),
    ]);

    expect(findEvidence(result, "exactEmail")).toMatchObject({
      strength: "strong",
      matchedValue: "shared@qq.com",
    });
    expect(findEvidence(result, "emailDomain")).toBeUndefined();
  });

  it("does not duplicate an exact email match with a domain evidence item", () => {
    const result = compareCompanies([
      company({ id: "a", companyName: "A", email: "finance@example.cn", emails: ["finance@example.cn"] }),
      company({ id: "b", companyName: "B", email: "finance@example.cn", emails: ["finance@example.cn"] }),
    ]);

    expect(findEvidence(result, "exactEmail")).toBeDefined();
    expect(findEvidence(result, "emailDomain")).toBeUndefined();
  });

  it("treats executive name matches across companies as strong evidence regardless of role", () => {
    const result = compareCompanies([
      company({ id: "a", companyName: "A", legalRepresentative: "陈明", executives: [] }),
      company({ id: "b", companyName: "B", legalRepresentative: "赵刚", executives: [{ name: "陈明", role: "监事" }] }),
    ]);

    expect(findEvidence(result, "samePersonName")).toMatchObject({
      strength: "strong",
      matchedValue: "陈明",
    });
  });

  it("includes company short names and roles for cross-company personnel matches", () => {
    const result = compareCompanies([
      company({
        id: "a",
        companyName: "开封市全康农业有限公司",
        shortName: "全康农业",
        legalRepresentative: "张三",
        executives: [{ name: "李晓", role: "财务负责人" }],
        shareholders: [],
      }),
      company({
        id: "b",
        companyName: "尉氏县雅美思再生资源有限公司",
        shortName: "雅美思",
        legalRepresentative: "王五",
        executives: [{ name: "李晓", role: "监事" }],
        shareholders: [],
      }),
    ]);

    expect(findEvidence(result, "samePersonName")).toMatchObject({
      matchedValue: "李晓",
      description: "全康农业（财务负责人）与雅美思（监事）姓名一致：李晓",
    });
    expect(result.conclusion).toContain("全康农业（财务负责人）与雅美思（监事）");
  });

  it("treats shareholder name matches across companies as strong people evidence", () => {
    const result = compareCompanies([
      company({ id: "a", companyName: "A", legalRepresentative: "陈明", executives: [], shareholders: ["李剑波"] }),
      company({ id: "b", companyName: "B", legalRepresentative: "赵刚", executives: [], shareholders: ["刘亚超", "李剑波"] }),
    ]);

    expect(findEvidence(result, "samePersonName")).toMatchObject({
      strength: "strong",
      matchedValue: "李剑波",
    });
  });

  it("compares all collected emails, not only the primary email", () => {
    const result = compareCompanies([
      company({ id: "a", companyName: "A", email: "641079312@qq.com", emails: ["641079312@qq.com", "cjz6988@qq.com"] }),
      company({ id: "b", companyName: "B", email: "other@example.com", emails: ["other@example.com", "CJZ6988@QQ.COM"] }),
    ]);

    expect(findEvidence(result, "exactEmail")).toMatchObject({
      strength: "strong",
      matchedValue: "cjz6988@qq.com",
    });
  });

  it("treats address token similarity as suspicious evidence", () => {
    const result = compareCompanies([
      company({ id: "a", companyName: "A", address: "上海市浦东新区张江高科技园区科苑路88号6幢401室" }),
      company({ id: "b", companyName: "B", address: "上海市浦东新区张江高科技园区科苑路99号" }),
    ]);

    expect(findEvidence(result, "addressSimilarity")).toMatchObject({
      strength: "suspicious",
    });
    expect(findEvidence(result, "addressSimilarity")?.normalizedValues).toContain("科苑路");
  });

  it("includes cancellation or revocation status as high-attention evidence", () => {
    const result = compareCompanies([cancelledCompanyWithCancellationDate, unrelatedCompany]);

    expect(findEvidence(result, "statusAttention")).toMatchObject({
      strength: "statusAttention",
      riskLevel: "high",
      companyIds: [cancelledCompanyWithCancellationDate.id],
    });
  });

  it("flags historical overlapping roles when a former CFO of one company is current supervisor of another", () => {
    const result = compareCompanies([companyAWithHistoricalCfo, companyBWithCurrentSupervisor], 2000);

    expect(findEvidence(result, "samePersonName")).toBeUndefined();
    const hit = findEvidence(result, "historicalOverlap");
    expect(hit).toMatchObject({
      strength: "strong",
      fieldLabel: "历史同期任职",
      matchedValue: "甲",
      companyIds: [companyAWithHistoricalCfo.id, companyBWithCurrentSupervisor.id],
    });
    expect(hit?.description).toContain("财务负责人");
    expect(hit?.description).toContain("监事");
    expect(hit?.description).toContain("2021-05-01 至 2024-06-10");
    expect(result.riskLevel).toBe("medium");
    expect(result.conclusion).toContain("历史同期任职");
  });

  it("flags possible historical overlap as suspicious when one side's start date is not disclosed", () => {
    const result = compareCompanies([companyAWithHistoricalCfo, companyBWithUnknownSupervisorStart], 2001);

    expect(findEvidence(result, "historicalOverlap")).toBeUndefined();
    const hit = findEvidence(result, "historicalOverlapPossible");
    expect(hit).toMatchObject({
      strength: "suspicious",
      fieldLabel: "历史任职待核实",
      matchedValue: "甲",
    });
    expect(hit?.description).toContain("监事");
    expect(hit?.description).toContain("起始");
    expect(result.riskLevel).toBe("low");
  });

  it("flags non-overlapping historical roles as a suspicious sequential clue instead of overlap", () => {
    const result = compareCompanies([companyAWithHistoricalCfo, companyBWithLateSupervisor], 2002);

    expect(result.evidence.some((item) => item.kind === "historicalOverlap" || item.kind === "historicalOverlapPossible")).toBe(false);
    expect(findEvidence(result, "historicalSequential")).toMatchObject({
      strength: "suspicious",
      ruleId: "H03",
    });
    expect(result.riskLevel).toBe("low");
  });

  it("does not add historical overlap evidence when the person already matches in current roles", () => {
    const currentA = { ...companyAWithHistoricalCfo, executives: [{ name: "甲", role: "财务负责人" }], personnelChanges: [] };
    const result = compareCompanies([currentA, companyBWithCurrentSupervisor], 2003);

    expect(findEvidence(result, "samePersonName")).toBeDefined();
    expect(result.evidence.some((item) => item.kind === "historicalOverlap" || item.kind === "historicalOverlapPossible")).toBe(false);
  });
});
