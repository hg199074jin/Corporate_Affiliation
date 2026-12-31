import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeHistoryRecord } from "../../src/background/history";
import { compareCompanies } from "../../src/shared/comparator";
import { recomputeResultWithReviews } from "../../src/shared/review";
import {
  activeCompanyWithMatchingPhone,
  activeCompanyWithTwoPhones,
  cancelledCompanyWithCancellationDate,
} from "../fixtures/companyData";

const detailHtml = readFileSync(resolve(process.cwd(), "src/detail/detail.html"), "utf8");
const detailBody = detailHtml.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? "";

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = detailBody;
  window.history.replaceState({}, "", "/?recordId=record-detail-test");
});

describe("detail page", () => {
  it("renders registered address and status date in the raw capture table", async () => {
    const companyWithHistory = {
      ...cancelledCompanyWithCancellationDate,
      personnelChanges: [
        {
          date: "2024-06-10",
          item: "财务负责人",
          role: "财务负责人" as const,
          before: "甲 [退出]",
          after: "乙 [新增]",
          joined: ["乙"],
          left: ["甲"],
        },
      ],
    };
    const result = compareCompanies(
      [activeCompanyWithTwoPhones, companyWithHistory],
      5000,
    );
    const record = makeHistoryRecord(result, 6000);
    const sendMessage = vi.fn().mockResolvedValue({
      type: "history.get.result",
      ok: true,
      data: { record },
    });
    Object.assign(chrome, { runtime: { sendMessage } });

    await import("../../src/detail/detail");

    await vi.waitFor(() => expect(document.getElementById("detail-status")?.textContent).toBe("明细页已加载"));
    expect(sendMessage).toHaveBeenCalledWith({ type: "history.get", recordId: "record-detail-test" });

    const rawTableText = document.getElementById("raw-table")?.textContent ?? "";
    expect(rawTableText).toContain(cancelledCompanyWithCancellationDate.address);
    expect(rawTableText).toContain("2014-11-18");
    expect(rawTableText).toContain("2024-03-15");
    expect(rawTableText).toContain("2024-06-10 财务负责人");
    expect(document.getElementById("company-list")?.textContent).toContain("历史人员变更（1 条）");

    expect(rawTableText).toContain("成立日期");
    expect(rawTableText).toContain("注册地址");
    expect(rawTableText).toContain("注销/吊销/异常状态时间");
    expect(rawTableText).toContain("历史人员变更");
    expect(document.querySelector(".raw-fields")).toBeTruthy();
  });

  it("sends review.set when excluding evidence and rerenders the excluded row", async () => {
    const result = compareCompanies(
      [activeCompanyWithTwoPhones, cancelledCompanyWithCancellationDate],
      5100,
    );
    let currentRecord = makeHistoryRecord(result, 5200);
    const evidenceId = currentRecord.result.evidence[0].id;
    const sendMessage = vi.fn(async (message: { type: string; recordId?: string; evidenceId?: string; status?: string; reason?: string }) => {
      if (message.type === "history.get") {
        return { type: "history.get.result", ok: true, data: { record: currentRecord } };
      }
      if (message.type === "review.set") {
        const target = currentRecord.result.evidence.find((item) => item.id === message.evidenceId);
        if (target) {
          target.reviewStatus = message.status as "unreviewed" | "confirmed" | "excluded";
          target.exclusionReason = message.reason;
        }
        currentRecord = {
          ...currentRecord,
          result: recomputeResultWithReviews(currentRecord.result),
        };
        return { type: "review.set.result", ok: true, data: { record: currentRecord } };
      }
      return { type: `${message.type}.result`, ok: true, data: {} };
    });
    Object.assign(chrome, { runtime: { sendMessage } });

    await import("../../src/detail/detail");
    await vi.waitFor(() => expect(document.getElementById("detail-status")?.textContent).toBe("明细页已加载"));
    const button = document.querySelector<HTMLButtonElement>(
      `[data-review-evidence="${evidenceId}"][data-review-status="excluded"]`,
    );
    expect(button).toBeTruthy();
    button?.click();

    await vi.waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "review.set",
          recordId: currentRecord.id,
          evidenceId,
          status: "excluded",
        }),
      ),
    );
    await vi.waitFor(() =>
      expect(document.getElementById("detail-status")?.textContent).toContain("已排除该证据并重算风险"),
    );
    expect(document.querySelectorAll(".row-excluded").length).toBeGreaterThan(0);
  });

  it("renders pair conclusions, folds coverage warnings, and shows source/rule metadata on evidence cards", async () => {
    const companyWithCoverageGap = {
      ...cancelledCompanyWithCancellationDate,
      moduleStatus: {
        biddingRecords: {
          state: "partial" as const,
          expected: 34,
          collected: 20,
          pages: 4,
          visitedPages: 4,
          retryable: true,
        },
      },
      warnings: ["招投标采集不完整：已采20/34条；未取得部分不等于0条，不能据此排除关联"],
    };
    const result = compareCompanies(
      [activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone, companyWithCoverageGap],
      5300,
    );
    const record = makeHistoryRecord(result, 5400);
    const sendMessage = vi.fn().mockResolvedValue({
      type: "history.get.result",
      ok: true,
      data: { record },
    });
    Object.assign(chrome, { runtime: { sendMessage } });

    await import("../../src/detail/detail");
    await vi.waitFor(() => expect(document.getElementById("detail-status")?.textContent).toBe("明细页已加载"));

    expect(document.querySelectorAll(".pair-table tbody tr")).toHaveLength(3);
    const pairText = document.getElementById("pair-summary")?.textContent ?? "";
    expect(pairText).toContain("采集覆盖");
    expect(pairText).toContain("采购时点");
    expect(pairText).toContain("企业状态高关注（独立提示，不参与关联评分）");
    expect(document.querySelectorAll(".evidence-card")).toHaveLength(result.evidence.length);
    expect(document.querySelector(".source-details")?.textContent).toContain("采集时间：");
    expect(document.querySelector(".evidence-card")?.textContent).toContain("规则：");
    expect(document.querySelectorAll(".raw-fields")).toHaveLength(3);
    expect(document.querySelectorAll(".warning-details")).toHaveLength(1);
    expect(document.querySelectorAll("#roster-table tr").length).toBeGreaterThan(0);
    expect(document.querySelector("#roster-table")?.textContent).toContain("法定代表人");
    expect(document.getElementById("roster-filter")).toBeTruthy();
  });

  it("expands folded details for print and shows neutral status-attention and missing-purchase-date wording", async () => {
    const companyWithCoverageGap = {
      ...cancelledCompanyWithCancellationDate,
      moduleStatus: {
        biddingRecords: {
          state: "partial" as const,
          expected: 34,
          collected: 20,
          pages: 4,
          visitedPages: 4,
          retryable: true,
        },
      },
      warnings: ["招投标采集不完整：已采20/34条；未取得部分不等于0条，不能据此排除关联"],
    };
    const result = compareCompanies(
      [activeCompanyWithTwoPhones, activeCompanyWithMatchingPhone, companyWithCoverageGap],
      5500,
    );
    const record = makeHistoryRecord(result, 5600);
    const sendMessage = vi.fn().mockResolvedValue({
      type: "history.get.result",
      ok: true,
      data: { record },
    });
    Object.assign(chrome, { runtime: { sendMessage } });

    await import("../../src/detail/detail");
    await vi.waitFor(() => expect(document.getElementById("detail-status")?.textContent).toBe("明细页已加载"));

    const allDetails = Array.from(document.querySelectorAll<HTMLDetailsElement>("details"));
    expect(allDetails.length).toBeGreaterThan(0);
    const initialOpen = allDetails.map((item) => item.open);
    expect(allDetails.some((item) => item.classList.contains("coverage-status") && !item.open)).toBe(true);
    expect(allDetails.some((item) => item.classList.contains("warning-details") && !item.open)).toBe(true);
    expect(document.body.textContent).not.toContain("点击展开");

    window.dispatchEvent(new Event("beforeprint"));
    expect(allDetails.every((item) => item.open)).toBe(true);
    window.dispatchEvent(new Event("afterprint"));
    expect(allDetails.map((item) => item.open)).toEqual(initialOpen);

    const statusCard = Array.from(document.querySelectorAll(".evidence-card")).find((card) =>
      card.textContent?.includes("企业状态"),
    );
    expect(statusCard?.textContent).toContain("高度关注（独立提示，不参与关联评分）");
    expect(statusCard?.textContent).not.toContain("高风险");
    expect(Array.from(document.querySelectorAll(".evidence-card")).some((card) =>
      card.textContent?.includes("采购日期未填写（待核实）"),
    )).toBe(true);
  });
});
