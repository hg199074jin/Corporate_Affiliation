import { makeHistoryRecord } from "../../src/background/history";
import { compareCompanies } from "../../src/shared/comparator";
import {
  addRecordAsBatch,
  analyzeProject,
  classifyTiming,
  createEmptyProject,
  importProjectJson,
} from "../../src/shared/projects";
import { activeCompanyWithMatchingPhone, activeCompanyWithTwoPhones } from "../fixtures/companyData";

describe("V2 audit projects", () => {
  it("saves batches as snapshots and analyzes repeated suppliers, fixed combinations and timing windows", () => {
    const project = createEmptyProject({
      name: "测试项目",
      auditedEntity: "某被审计单位",
      auditYear: "2024",
      procurementMatter: "三方询价",
      procurementDate: "2024-04-15",
      now: 1000,
    });
    const result1 = compareCompanies([activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone], 2000);
    const record1 = makeHistoryRecord(result1, 2001);
    const result2 = compareCompanies([
      { ...activeCompanyWithTwoPhones, changeRecords: [{ date: "2024-06-01", item: "财务负责人", before: "甲 [退出]", after: "乙 [新增]" }] },
      activeCompanyWithMatchingPhone,
    ], 3000);
    const record2 = makeHistoryRecord(result2, 3001);

    const withFirst = addRecordAsBatch(project, record1, { batchName: "批次1", now: 1100 });
    const withSecond = addRecordAsBatch(withFirst, record2, { batchName: "批次2", procurementDate: "2024-04-20", now: 1200 });
    const analysis = analyzeProject(withSecond);

    expect(analysis.batchCount).toBe(2);
    expect(analysis.uniqueCompanyCount).toBe(2);
    expect(analysis.repeatedRecords).toHaveLength(2);
    expect(analysis.fixedCombinations).toHaveLength(1);
    expect(analysis.fixedCombinations[0].count).toBe(2);
    expect(analysis.timingFacts.some((fact) => fact.companyName === activeCompanyWithTwoPhones.companyName)).toBe(true);
    expect(withSecond.records).toHaveLength(2);
  });

  it("classifies change dates around procurement date into 1/3/6 month windows", () => {
    expect(classifyTiming("2024-04-01", "2024-04-15").window).toBe("1m");
    expect(classifyTiming("2024-02-01", "2024-04-15").window).toBe("3m");
    expect(classifyTiming("2023-12-01", "2024-04-15").window).toBe("6m");
    expect(classifyTiming("2020-01-01", "2024-04-15").window).toBe("outside");
    expect(classifyTiming("2024-04-15", null).window).toBe("outside");
  });

  it("round-trips project JSON with schema validation", () => {
    const project = createEmptyProject({
      name: "导出测试",
      auditedEntity: "甲方",
      auditYear: "2025",
      procurementMatter: "采购",
      procurementDate: "2024-04-15",
      now: 100,
    });
    const imported = importProjectJson(JSON.stringify(project));

    expect(imported).toEqual(project);
    expect(() => importProjectJson(JSON.stringify({ schemaVersion: "1" }))).toThrow();
  });

  it("reports synchronized changes across companies within 31 days and includes shareholder changes in timing facts", () => {
    const first = {
      ...activeCompanyWithTwoPhones,
      changeRecords: [{ date: "2024-04-10", item: "财务负责人", before: "甲 [退出]", after: "乙 [新增]" }],
      shareholderChanges: [
        { date: "2024-04-20", item: "股东出资变更", before: "", after: "", joined: ["丙"], left: ["丁"] },
      ],
    };
    const second = {
      ...activeCompanyWithMatchingPhone,
      changeRecords: [{ date: "2024-04-25", item: "财务负责人", before: "戊 [退出]", after: "己 [新增]" }],
    };
    const record = makeHistoryRecord(compareCompanies([first, second], 3500), 3501);
    const project = createEmptyProject({
      name: "同步变更测试",
      auditedEntity: "甲方",
      auditYear: "2024",
      procurementMatter: "询价",
      procurementDate: "2024-04-15",
      now: 100,
    });
    const analysis = analyzeProject(addRecordAsBatch(project, record, { now: 200 }));

    expect(analysis.synchronizedChanges.some((item) => item.item === "财务负责人")).toBe(true);
    expect(analysis.timingFacts.some((fact) => fact.item === "股东出资变更")).toBe(true);
  });

  it("marks fixed supplier combinations appearing in at least three batches", () => {
    const record = makeHistoryRecord(
      compareCompanies([activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone], 3600),
      3601,
    );
    const base = createEmptyProject({
      name: "组合提示",
      auditedEntity: "甲方",
      auditYear: "2024",
      procurementMatter: "批次",
      procurementDate: "2024-04-15",
      now: 100,
    });
    let project = base;
    for (let index = 0; index < 3; index += 1) {
      project = addRecordAsBatch({ ...project, batches: project.batches }, record, { now: 200 + index });
    }
    const analysis = analyzeProject(project);

    expect(analysis.fixedCombinations[0].count).toBe(3);
    expect(analysis.fixedCombinationAlerts).toHaveLength(1);
    expect(analysis.fixedCombinationAlerts[0].count).toBe(3);
  });
});
