import { describe, expect, it } from "vitest";
import { makeHistoryRecord } from "../../src/background/history";
import * as XLSX from "xlsx";
import { compareCompanies } from "../../src/shared/comparator";
import { buildComparisonWorkbook } from "../../src/shared/excel";
import {
  addRecordAsBatch,
  analyzeProject,
  createEmptyProject,
} from "../../src/shared/projects";
import {
  annotateEvidenceAtPurchase,
  evaluateEvidenceAtPurchase,
} from "../../src/shared/purchaseTiming";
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
import { cancelledPredecessor, successorCompany } from "../fixtures/lifecycleData";

function withChangeCoverage(
  company: CompanyCapture,
  state: "loaded" | "partial" | "timeout" = "loaded",
  extra: { expected?: number | null; collected?: number } = {},
): CompanyCapture {
  return {
    ...company,
    moduleStatus: {
      ...(company.moduleStatus ?? {}),
      changeRecords: {
        state,
        expected: extra.expected ?? null,
        collected: extra.collected ?? 5,
        pages: 1,
        visitedPages: state === "timeout" ? 0 : 1,
      },
    },
  };
}

describe("purchase-date evidence evaluation", () => {
  it("evaluates historical overlap by actual role intervals: valid, sequential and unknown date", () => {
    const result = compareCompanies(
      [withChangeCoverage(companyAWithHistoricalCfo), withChangeCoverage(companyBWithCurrentSupervisor)],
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
      [withChangeCoverage(companyAWithHistoricalCfo), withChangeCoverage(companyBWithUnknownSupervisorStart)],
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
    const first: CompanyCapture = withChangeCoverage({
      ...activeCompanyWithTwoPhones,
      id: "rejoin-a",
      companyName: "恢复甲公司",
      legalRepresentative: "负责人甲",
      executives: [{ name: "李雷", role: "董事" }],
      personnelChanges: personChanges,
    });
    const second: CompanyCapture = withChangeCoverage({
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
    });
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
        [withChangeCoverage(companyAWithHistoricalCfo), withChangeCoverage(companyBWithCurrentSupervisor)],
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

  it("does not let same-day capture turn an expired historical relation into valid", () => {
    const capturedAt = Date.parse("2025-11-03T12:00:00Z");
    const first = withChangeCoverage({ ...companyAWithHistoricalCfo, capturedAt });
    const second = withChangeCoverage({ ...companyBWithCurrentSupervisor, capturedAt });
    const result = compareCompanies([first, second], 5400);
    const hit = result.evidence.find((item) => item.kind === "historicalOverlap")!;

    const evaluation = evaluateEvidenceAtPurchase(hit, result.companies, "2025-11-03");

    expect(evaluation.status).toBe("sequential");
    expect(evaluation.note).toContain("采购日2025-11-03");
    expect(evaluation.note).not.toContain("当前页面快照");
  });

  it("returns unknown when any involved company snapshot is missing", () => {
    const result = compareCompanies(
      [withChangeCoverage(companyAWithHistoricalCfo), withChangeCoverage(companyBWithCurrentSupervisor)],
      5450,
    );
    const hit = result.evidence.find((item) => item.kind === "historicalOverlap")!;
    const evaluation = evaluateEvidenceAtPurchase(
      { ...hit, companyIds: [...hit.companyIds, "missing-company"] },
      result.companies,
      "2022-06-01",
    );

    expect(evaluation.status).toBe("unknown");
    expect(evaluation.note).toContain("缺失");
  });

  it("does not extend an open-ended current role indefinitely into a future procurement date", () => {
    const capturedAt = Date.parse("2025-11-03T12:00:00Z");
    const roleChange = {
      date: "2020-01-01",
      item: "主要人员变更",
      role: "主要人员" as const,
      before: "",
      after: "雷某 [新增]",
      joined: ["雷某"],
      left: [],
    };
    const first = withChangeCoverage({
      ...activeCompanyWithTwoPhones,
      id: "future-a",
      companyName: "未来甲公司",
      legalRepresentative: "负责人甲",
      executives: [{ name: "雷某", role: "董事" }],
      personnelChanges: [roleChange],
      capturedAt,
    });
    const second = withChangeCoverage({
      ...activeCompanyWithMatchingPhone,
      id: "future-b",
      companyName: "未来乙公司",
      legalRepresentative: "负责人乙",
      executives: [{ name: "雷某", role: "监事" }],
      personnelChanges: [roleChange],
      capturedAt,
    });
    const result = compareCompanies([first, second], 5460);
    const hit = result.evidence.find(
      (item) => item.kind === "samePersonName" && item.matchedValue === "雷某",
    )!;

    const future = evaluateEvidenceAtPurchase(hit, result.companies, "2026-12-31");
    expect(future.status).toBe("possible");
    expect(future.note).toContain("待核实");
  });

  it("downgrades definite valid/sequential role conclusions when change history is incomplete", () => {
    const first = withChangeCoverage(companyAWithHistoricalCfo, "partial", {
      expected: 47,
      collected: 10,
    });
    const second = withChangeCoverage(companyBWithCurrentSupervisor);
    const result = compareCompanies([first, second], 5470);
    const hit = result.evidence.find((item) => item.kind === "historicalOverlap")!;

    const wouldBeValid = evaluateEvidenceAtPurchase(hit, result.companies, "2022-06-01");
    expect(wouldBeValid.status).toBe("possible");
    expect(wouldBeValid.note).toContain("历史变更公示不完整");

    const wouldBeSequential = evaluateEvidenceAtPurchase(hit, result.companies, "2025-01-01");
    expect(wouldBeSequential.status).toBe("unknown");
    expect(wouldBeSequential.note).toContain("不能确认采购日为非同期");
  });

  it("writes purchase-date status and note into annotated Excel evidence rows", () => {
    const result = compareCompanies(
      [withChangeCoverage(companyAWithHistoricalCfo), withChangeCoverage(companyBWithCurrentSupervisor)],
      5480,
    );
    const annotated = {
      ...result,
      evidence: result.evidence.map((item) =>
        annotateEvidenceAtPurchase(item, result.companies, "2022-06-01"),
      ),
    };
    const workbook = buildComparisonWorkbook(annotated);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets["证据明细"],
      { defval: "" },
    );
    const overlap = rows.find((row) => row["规则ID"] === "H01");

    expect(overlap?.["采购时点状态"]).toBe("valid");
    expect(String(overlap?.["采购时点说明"])).toContain("采购日2022-06-01");
  });

  it("does not mark a cancelled predecessor's retained person/phone/beneficiary facts as valid on a same-day or later purchase date", () => {
    const result = compareCompanies([cancelledPredecessor, successorCompany], 5490);
    const targets = result.evidence.filter((item) =>
      ["legalRepresentative", "exactPhone", "commonBeneficialOwner"].includes(item.kind) ||
      (item.ruleId === "H07" && item.kind === "historicalSequential"),
    );
    expect(targets.length).toBeGreaterThanOrEqual(4);

    for (const item of targets) {
      const sameDay = evaluateEvidenceAtPurchase(
        item,
        result.companies,
        "2026-12-30",
      );
      expect(sameDay.status).toBe("sequential");
      expect(sameDay.note).toContain("注销");
      expect(sameDay.note).toContain("留存信息");

      const beforeSuccessorEstablished = evaluateEvidenceAtPurchase(
        item,
        result.companies,
        "2018-06-01",
      );
      expect(beforeSuccessorEstablished.status).toBe("sequential");
      expect(beforeSuccessorEstablished.note).toContain("尚未成立");

      expect(evaluateEvidenceAtPurchase(item, result.companies, null).status).toBe("unknown");
    }
  });

  it("does not treat revocation as automatic termination like cancellation", () => {
    const revoked = {
      ...cancelledPredecessor,
      status: "吊销",
      statusAttention: {
        kind: "revocation" as const,
        date: "2019-10-15",
        label: "吊销",
        rawText: "吊销 2019-10-15",
      },
    };
    const result = compareCompanies([revoked, successorCompany], 5491);
    const legal = result.evidence.find((item) => item.kind === "legalRepresentative")!;

    expect(result.evidence.some((item) => item.ruleId === "H07")).toBe(false);
    expect(evaluateEvidenceAtPurchase(legal, result.companies, "2026-12-30").status).not.toBe("sequential");
  });
});
