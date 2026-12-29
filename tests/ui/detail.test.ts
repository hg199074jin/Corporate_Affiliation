import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeHistoryRecord } from "../../src/background/history";
import { compareCompanies } from "../../src/shared/comparator";
import {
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

    const rawHeaderText = document.getElementById("raw-table")?.closest("table")?.querySelector("thead")?.textContent ?? "";
    expect(rawHeaderText).toContain("成立日期");
    expect(rawHeaderText).toContain("注册地址");
    expect(rawHeaderText).toContain("注销/吊销/异常状态时间");
    expect(rawHeaderText).toContain("历史人员变更");
  });
});
