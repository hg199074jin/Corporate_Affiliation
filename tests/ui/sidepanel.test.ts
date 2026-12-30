import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeHistoryRecord } from "../../src/background/history";
import { compareCompanies } from "../../src/shared/comparator";
import type { CompanyCapture, HistoryRecord, SidePanelState } from "../../src/shared/types";
import {
  activeCompanyWithMatchingPhone,
  activeCompanyWithTwoPhones,
  cancelledCompanyWithCancellationDate,
} from "../fixtures/companyData";

const sidepanelHtml = readFileSync(resolve(process.cwd(), "src/sidepanel/sidepanel.html"), "utf8");
const sidepanelBody = sidepanelHtml.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? "";

function mountSidepanel(): void {
  document.body.innerHTML = sidepanelBody;
}

function createRecord(index: number): HistoryRecord {
  const result = compareCompanies([activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone], 1000 + index);
  const record = makeHistoryRecord(result, 3000 + index);
  return { ...record, id: `history-${index}`, title: `记录${index}` };
}

function mockRuntime(state: SidePanelState) {
  const sendMessage = vi.fn(async (message: { type: string; recordId?: string }) => {
    switch (message.type) {
      case "captures.list":
        return { type: "captures.list.result", ok: true, data: state };
      case "captures.clear":
        state.captures = [];
        state.latestResult = null;
        return { type: "captures.clear.result", ok: true, data: { captures: [] } };
      case "detail.open":
        return { type: "detail.open.result", ok: true, data: { url: "chrome-extension://test/detail.html" } };
      default:
        return { type: `${message.type}.result`, ok: true, data: {} };
    }
  });
  Object.assign(chrome, { runtime: { sendMessage } });
  return sendMessage;
}

async function importSidepanel(): Promise<void> {
  await import("../../src/sidepanel/sidepanel");
}

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = "";
  window.history.replaceState({}, "", "/");
});

describe("sidepanel", () => {
  it("opens the clicked history record instead of always opening the latest one", async () => {
    const newest = createRecord(2);
    const older = createRecord(1);
    const sendMessage = mockRuntime({ captures: [], latestResult: null, history: [newest, older] });
    mountSidepanel();

    await importSidepanel();
    await vi.waitFor(() => expect(document.querySelectorAll(".history-item")).toHaveLength(2));

    document.querySelector<HTMLButtonElement>(`[data-open-record="${older.id}"]`)?.click();

    await vi.waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith({ type: "detail.open", recordId: older.id }),
    );
    expect(sendMessage).not.toHaveBeenCalledWith({ type: "detail.open", recordId: newest.id });
  });

  it("renders 20 history records and resets the result area after clearing captures", async () => {
    const latestRecord = createRecord(0);
    const history = [latestRecord, ...Array.from({ length: 19 }, (_, index) => createRecord(index + 1))];
    const state: SidePanelState = {
      captures: [activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone],
      latestResult: latestRecord.result,
      history,
    };
    mockRuntime(state);
    mountSidepanel();

    await importSidepanel();
    await vi.waitFor(() => expect(document.querySelectorAll(".history-item")).toHaveLength(20));
    expect(document.getElementById("risk-badge")?.textContent).not.toBe("未生成");

    document.getElementById("clear-captures")?.click();

    await vi.waitFor(() => expect(document.getElementById("risk-badge")?.textContent).toBe("未生成"));
    expect(document.getElementById("capture-list")?.textContent).toContain("暂无采集企业");
    expect(document.getElementById("result-summary")?.textContent).toContain("采集至少两家企业后生成比对结果");
    expect(document.querySelectorAll(".history-item")).toHaveLength(20);
  });

  it("shows the common-count notice at 3 companies and the status date on the company card", async () => {
    const companyWithHistory: CompanyCapture = {
      ...cancelledCompanyWithCancellationDate,
      personnelChanges: [
        {
          date: "2024-06-10",
          item: "财务负责人",
          role: "财务负责人",
          before: "甲 [退出]",
          after: "乙 [新增]",
          joined: ["乙"],
          left: ["甲"],
        },
      ],
      changeRecords: [
        {
          date: "2024-06-10",
          item: "财务负责人",
          before: "甲 [退出]",
          after: "乙 [新增]",
        },
        {
          date: "2024-05-01",
          item: "公司住所变更",
          before: "旧址",
          after: "新址",
        },
      ],
    };
    const state: SidePanelState = {
      captures: [activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone, companyWithHistory],
      latestResult: null,
      history: [],
    };
    mockRuntime(state);
    mountSidepanel();

    await importSidepanel();
    await vi.waitFor(() => expect(document.getElementById("capture-list")?.textContent).toContain("注销（2024-03-15）"));
    expect(document.getElementById("capture-list")?.textContent).toContain("成立日期：2016-03-18");
    expect(document.getElementById("capture-list")?.textContent).toContain("历史变更：2 条（人员任职 1 条）");
    const notice = document.getElementById("limit-notice");
    expect(notice?.classList.contains("hidden")).toBe(false);
    expect(notice?.textContent).toContain("已达到常用比对数量（3 家）");
  });

  it("shows retained personnel and address changes in the correction dialog", async () => {
    const company: CompanyCapture = {
      ...cancelledCompanyWithCancellationDate,
      personnelChanges: [
        {
          date: "2024-06-10",
          item: "财务负责人",
          role: "财务负责人",
          before: "甲 [退出]",
          after: "乙 [新增]",
          joined: ["乙"],
          left: ["甲"],
        },
      ],
      changeRecords: [
        {
          date: "2024-06-10",
          item: "财务负责人",
          before: "甲 [退出]",
          after: "乙 [新增]",
        },
        {
          date: "2024-05-01",
          item: "公司住所变更",
          before: "旧址",
          after: "新址",
        },
      ],
    };
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
    mockRuntime({ captures: [company], latestResult: null, history: [] });
    mountSidepanel();

    await importSidepanel();
    await vi.waitFor(() => expect(document.querySelector("[data-edit]")).toBeTruthy());
    document.querySelector<HTMLButtonElement>("[data-edit]")?.click();

    await vi.waitFor(() => expect(document.getElementById("edit-change-list")?.textContent).toContain("公司住所变更"));
    expect(document.getElementById("edit-change-summary")?.textContent).toContain("共 2 条");
    expect(document.getElementById("edit-change-summary")?.textContent).toContain("人员任职变更 1 条");
    const listText = document.getElementById("edit-change-list")?.textContent ?? "";
    expect(listText).toContain("财务负责人");
    expect(listText).toContain("人员比对");
    expect(listText).toContain("变更前：甲 [退出]");
    expect(listText).toContain("变更后：新址");
  });

  it("keeps the copied status message after rendering", async () => {
    const record = createRecord(0);
    const state: SidePanelState = {
      captures: [activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone],
      latestResult: record.result,
      history: [record],
    };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    mockRuntime(state);
    mountSidepanel();

    await importSidepanel();
    await vi.waitFor(() => expect(document.getElementById("copy-conclusion")?.hasAttribute("disabled")).toBe(false));

    document.getElementById("copy-conclusion")?.click();

    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(document.getElementById("status-text")?.textContent).toBe("结论已复制"));
  });

  it("shows module coverage gaps on the capture card", async () => {
    const incompleteCapture: CompanyCapture = {
      ...activeCompanyWithTwoPhones,
      moduleStatus: {
        biddingRecords: {
          state: "partial",
          expected: 179,
          collected: 10,
          pages: 18,
          visitedPages: 1,
          retryable: true,
        },
      },
    };
    mockRuntime({ captures: [incompleteCapture], latestResult: null, history: [] });
    mountSidepanel();

    await importSidepanel();
    await vi.waitFor(() => expect(document.querySelector(".company-card")).toBeTruthy());

    const text = document.getElementById("capture-list")?.textContent ?? "";
    expect(text).toContain("采集覆盖");
    expect(text).toContain("招投标");
    expect(text).toContain("部分采集");
    expect(text).toContain("10/179");
    expect(text).toContain("1/18页");
  });
});
