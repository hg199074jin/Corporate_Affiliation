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
      project = addRecordAsBatch(
        { ...project, batches: project.batches },
        record,
        {
          now: 200 + index,
          batchName: `真实批次${index + 1}`,
          procurementDate: `2024-04-0${index + 1}`,
        },
      );
    }
    const analysis = analyzeProject(project);

    expect(analysis.fixedCombinations[0].count).toBe(3);
    expect(analysis.fixedCombinationAlerts).toHaveLength(1);
    expect(analysis.fixedCombinationAlerts[0].count).toBe(3);
  });

  it("does not create false repeated combinations when the same real batch is saved or imported twice", () => {
    const base = createEmptyProject({
      name: "重复保存",
      auditedEntity: "甲方",
      auditYear: "2024",
      procurementMatter: "询价",
      procurementDate: "2024-04-15",
      now: 100,
    });
    const record = makeHistoryRecord(
      compareCompanies([activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone], 3800),
      3801,
    );
    const once = addRecordAsBatch(base, record, {
      batchName: "第一次保存",
      procurementDate: "2024-04-15",
      now: 200,
    });
    const regeneratedRecord = makeHistoryRecord(
      compareCompanies(
        [{ ...activeCompanyWithTwoPhones }, { ...activeCompanyWithMatchingPhone }],
        3900,
      ),
      3901,
    );
    const twice = addRecordAsBatch(once, regeneratedRecord, {
      batchId: once.batches[0].id,
      batchName: "第一次保存",
      procurementDate: "2024-04-15",
      now: 300,
    });

    expect(twice.batches).toHaveLength(1);
    expect(twice.batches[0].name).toBe("第一次保存");
    expect(twice.records).toHaveLength(2);
    expect(analyzeProject(twice).batchCount).toBe(1);
    expect(analyzeProject(twice).fixedCombinations).toHaveLength(0);
    expect(analyzeProject(twice).supplierFrequency.every((item) => item.batches === 1)).toBe(true);

    const importedDuplicate = {
      ...twice,
      batches: [...twice.batches, { ...twice.batches[0] }],
    };
    const importedAnalysis = analyzeProject(importedDuplicate);
    expect(importedAnalysis.batchCount).toBe(1);
    expect(importedAnalysis.fixedCombinations).toHaveLength(0);

    const sameNameDifferentId = {
      ...twice,
      batches: [...twice.batches, { ...twice.batches[0], id: "batch-distinct-same-name" }],
    };
    const distinctAnalysis = analyzeProject(sameNameDifferentId);
    expect(distinctAnalysis.batchCount).toBe(2);
    expect(distinctAnalysis.suspectedDuplicateBatches).toHaveLength(1);
  });

  it("keeps two distinct procurement matters on the same date with the same supplier combination", () => {
    const base = createEmptyProject({
      name: "同日不同事项",
      auditedEntity: "甲方",
      auditYear: "2024",
      procurementMatter: "第一批办公用品",
      procurementDate: "2024-04-15",
      now: 100,
    });
    const record = makeHistoryRecord(
      compareCompanies([activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone], 3810),
      3811,
    );
    const first = addRecordAsBatch(base, record, {
      batchName: "第一批办公用品",
      procurementDate: "2024-04-15",
      now: 200,
    });
    const second = addRecordAsBatch(first, record, {
      batchName: "第二批后勤物资",
      procurementDate: "2024-04-15",
      now: 300,
    });
    const analysis = analyzeProject(second);

    expect(second.batches).toHaveLength(2);
    expect(analysis.batchCount).toBe(2);
    expect(analysis.fixedCombinations).toHaveLength(1);
    expect(analysis.fixedCombinations[0].count).toBe(2);
    expect(analysis.suspectedDuplicateBatches).toHaveLength(1);
    expect(analysis.suspectedDuplicateBatches[0].batchNames).toEqual([
      "第一批办公用品",
      "第二批后勤物资",
    ]);

    const repeatedFirst = addRecordAsBatch(second, record, {
      batchId: second.batches[0].id,
      batchName: "第一批办公用品",
      procurementDate: "2024-04-15",
      now: 400,
    });
    expect(repeatedFirst.batches).toHaveLength(2);
    expect(analyzeProject(repeatedFirst).batchCount).toBe(2);
  });

  it("keeps same-name companies with different credit codes as two subjects", () => {
    const base = createEmptyProject({
      name: "同名不同码",
      auditedEntity: "甲方",
      auditYear: "2024",
      procurementMatter: "询价",
      procurementDate: "2024-04-15",
      now: 100,
    });
    const first = {
      ...activeCompanyWithTwoPhones,
      id: "entity-a",
      companyName: "同名有限公司",
      shortName: "同名A",
      creditCode: "91110000AAAA00001X",
    };
    const second = {
      ...activeCompanyWithMatchingPhone,
      id: "entity-b",
      companyName: "同名有限公司",
      shortName: "同名B",
      creditCode: "91110000BBBB00002X",
    };
    const record = makeHistoryRecord(compareCompanies([first, second], 4000), 4001);
    const analysis = analyzeProject(
      addRecordAsBatch(base, record, { batchName: "同名一批", procurementDate: "2024-04-15", now: 200 }),
    );

    expect(analysis.uniqueCompanyCount).toBe(2);
    expect(analysis.supplierFrequency).toHaveLength(2);
    expect(analysis.supplierFrequency.every((item) => item.companyName === "同名有限公司")).toBe(true);
    expect(analysis.supplierFrequency.every((item) => item.batches === 1)).toBe(true);
  });

  it("merges a renamed company with the same credit code and maps a legacy name to the coded subject", () => {
    const base = createEmptyProject({
      name: "曾用名同码",
      auditedEntity: "甲方",
      auditYear: "2024",
      procurementMatter: "询价",
      procurementDate: "2024-04-01",
      now: 100,
    });
    const legacy = {
      ...activeCompanyWithTwoPhones,
      id: "entity-a-old",
      companyName: "旧名有限公司",
      shortName: "旧名",
      creditCode: undefined,
      capturedAt: 1000,
    };
    const renamed = {
      ...activeCompanyWithTwoPhones,
      id: "entity-a-new",
      companyName: "新名有限公司",
      shortName: "新名",
      creditCode: "91110000SAME0001X",
      formerNames: ["旧名有限公司"],
      capturedAt: 2000,
    };
    const stable = {
      ...activeCompanyWithMatchingPhone,
      id: "entity-b",
      companyName: "稳定有限公司",
      shortName: "稳定",
      creditCode: "91110000STABLE02X",
      capturedAt: 1500,
    };
    const firstRecord = makeHistoryRecord(compareCompanies([legacy, stable], 4100), 4101);
    const secondRecord = makeHistoryRecord(compareCompanies([renamed, stable], 4200), 4201);
    let project = addRecordAsBatch(base, firstRecord, {
      batchName: "四月批次",
      procurementDate: "2024-04-01",
      now: 200,
    });
    project = addRecordAsBatch(project, secondRecord, {
      batchName: "五月批次",
      procurementDate: "2024-05-01",
      now: 300,
    });
    const analysis = analyzeProject(project);

    expect(analysis.batchCount).toBe(2);
    expect(analysis.uniqueCompanyCount).toBe(2);
    expect(analysis.fixedCombinations).toHaveLength(1);
    expect(analysis.fixedCombinations[0].count).toBe(2);
    expect(analysis.fixedCombinations[0].companyNames).toContain("新名有限公司");
    expect(analysis.fixedCombinations[0].companyNames).not.toContain("旧名有限公司");
    expect(analysis.supplierFrequency.find((item) => item.companyName === "新名有限公司")).toMatchObject({
      batches: 2,
      records: 2,
    });
    expect(analysis.supplierFrequency.some((item) => item.companyName === "旧名有限公司")).toBe(false);
  });
});
