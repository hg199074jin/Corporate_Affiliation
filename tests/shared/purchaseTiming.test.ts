import { describe, expect, it } from "vitest";
import { makeHistoryRecord } from "../../src/background/history";
import { compareCompanies } from "../../src/shared/comparator";
import {
  addRecordAsBatch,
  analyzeProject,
  createEmptyProject,
} from "../../src/shared/projects";
import { evaluateEvidenceAtPurchase } from "../../src/shared/purchaseTiming";
import type { CompanyCapture } from "../../src/shared/types";
import {
  activeCompanyWithMatchingPhone,
  activeCompanyWithTwoPhones,
} from "../fixtures/companyData";
import {
  companyAWithHistoricalCfo,
  companyBWithCurrentSupervisor,
  companyBWithUnknownSupervisorStart,
} from "../fixtures/historicalRoleData";

describe("purchase-date evidence evaluation", () => {
  it("evaluates historical overlap by actual role intervals: valid, sequential and unknown date", () => {
    const result = compareCompanies(
      [companyAWithHistoricalCfo, companyBWithCurrentSupervisor],
      5000,
    );
    const hit = result.evidence.find((item) => item.kind === "historicalOverlap")!;

    const valid = evaluateEvidenceAtPurchase(hit, result.companies, "2022-06-01");
    expect(valid.status).toBe("valid");
    expect(valid.effectivePeriod).toEqual({ start: "2021-05-01", end: "2024-06-10" });

    const ended = evaluateEvidenceAtPurchase(hit, result.companies, "2025-01-01");
    expect(ended.status).toBe("sequential");
    expect(ended.note).toContain("采购日2025-01-01");
    expect(ended.note).toContain("未形成同期关系");

    const missingDate = evaluateEvidenceAtPurchase(hit, result.companies, null);
    expect(missingDate.status).toBe("unknown");
    expect(missingDate.note).toContain("未提供有效采购日期");
  });

  it("marks historical overlap as possible when one role start date is not disclosed", () => {
    const result = compareCompanies(
      [companyAWithHistoricalCfo, companyBWithUnknownSupervisorStart],
      5001,
    );
    const hit = result.evidence.find((item) => item.kind === "historicalOverlapPossible")!;

    const evaluation = evaluateEvidenceAtPurchase(hit, result.companies, "2022-06-01");

    expect(evaluation.status).toBe("possible");
    expect(evaluation.note).toContain("起始日期未公示");
  });

  it("does not describe a current-only snapshot as established at a historical purchase date", () => {
    const capturedAt = Date.parse("2025-11-03T12:00:00Z");
    const first = { ...activeCompanyWithTwoPhones, capturedAt };
    const second = { ...activeCompanyWithMatchingPhone, capturedAt };
    const result = compareCompanies([first, second], 5100);
    const phone = result.evidence.find((item) => item.kind === "exactPhone")!;

    const earlier = evaluateEvidenceAtPurchase(phone, result.companies, "2022-01-01");
    expect(earlier.status).toBe("current_only");
    expect(earlier.note).toContain("2025-11-03");
    expect(earlier.note).toContain("2022-01-01");
    expect(earlier.note).toContain("不能证明");

    const sameDay = evaluateEvidenceAtPurchase(phone, result.companies, "2025-11-03");
    expect(sameDay.status).toBe("valid");
  });

  it("covers leave-and-rejoin intervals when judging a purchase date", () => {
    const personChanges = [
      {
        date: "2020-01-01",
        item: "主要人员变更",
        role: "主要人员" as const,
        before: "",
        after: "李雷 [新增]",
        joined: ["李雷"],
        left: [],
      },
      {
        date: "2022-01-01",
        item: "主要人员变更",
        role: "主要人员" as const,
        before: "李雷 [退出]",
        after: "",
        joined: [],
        left: ["李雷"],
      },
      {
        date: "2024-01-01",
        item: "主要人员变更",
        role: "主要人员" as const,
        before: "",
        after: "李雷 [新增]",
        joined: ["李雷"],
        left: [],
      },
    ];
    const first: CompanyCapture = {
      ...activeCompanyWithTwoPhones,
      id: "rejoin-a",
      companyName: "恢复甲公司",
      legalRepresentative: "负责人甲",
      executives: [{ name: "李雷", role: "董事" }],
      personnelChanges: personChanges,
    };
    const second: CompanyCapture = {
      ...activeCompanyWithMatchingPhone,
      id: "rejoin-b",
      companyName: "恢复乙公司",
      legalRepresentative: "负责人乙",
      executives: [{ name: "李雷", role: "监事" }],
      personnelChanges: [
        {
          date: "2019-01-01",
          item: "主要人员变更",
          role: "主要人员",
          before: "",
          after: "李雷 [新增]",
          joined: ["李雷"],
          left: [],
        },
      ],
    };
    const result = compareCompanies([first, second], 5200);
    const samePerson = result.evidence.find(
      (item) => item.kind === "samePersonName" && item.matchedValue === "李雷",
    )!;

    expect(evaluateEvidenceAtPurchase(samePerson, result.companies, "2021-06-01").status).toBe("valid");
    expect(evaluateEvidenceAtPurchase(samePerson, result.companies, "2023-06-01").status).toBe("sequential");
    expect(evaluateEvidenceAtPurchase(samePerson, result.companies, "2025-01-01").status).toBe("valid");
  });

  it("records purchase-date status counts and findings for each project batch", () => {
    const record = makeHistoryRecord(
      compareCompanies(
        [companyAWithHistoricalCfo, companyBWithCurrentSupervisor],
        5300,
      ),
      5301,
    );
    const base = createEmptyProject({
      name: "采购时点测试",
      auditedEntity: "甲方",
      auditYear: "2024",
      procurementMatter: "询价",
      procurementDate: "2022-06-01",
      now: 100,
    });
    const withBatch = addRecordAsBatch(base, record, {
      batchName: "2022采购",
      procurementDate: "2022-06-01",
      now: 200,
    });
    const analysis = analyzeProject(withBatch);
    const overlap = analysis.purchaseFindings.find((item) => item.kind === "historicalOverlap");

    expect(overlap).toMatchObject({
      batchName: "2022采购",
      procurementDate: "2022-06-01",
      asOfPurchaseStatus: "valid",
      effectivePeriod: { start: "2021-05-01", end: "2024-06-10" },
    });
    expect(overlap?.asOfPurchaseNote).toContain("采购日2022-06-01");
    expect(analysis.purchaseStatusCounts.valid).toBeGreaterThanOrEqual(1);
    expect(
      Object.values(analysis.purchaseStatusCounts).reduce((total, count) => total + count, 0),
    ).toBe(analysis.purchaseFindings.length);

    const noDateBase = createEmptyProject({
      name: "无采购日期",
      auditedEntity: "甲方",
      auditYear: "2024",
      procurementMatter: "询价",
      procurementDate: null,
      now: 300,
    });
    const noDateAnalysis = analyzeProject(
      addRecordAsBatch(noDateBase, record, {
        batchName: "日期未知",
        procurementDate: null,
        now: 400,
      }),
    );
    expect(noDateAnalysis.purchaseStatusCounts.valid).toBe(0);
    expect(noDateAnalysis.purchaseFindings.every((item) => item.asOfPurchaseStatus === "unknown")).toBe(true);
  });
});
