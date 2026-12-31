import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleExtensionMessage } from "../../src/background/messaging";
import { readCaptures } from "../../src/background/storage";
import { activeCompanyWithTwoPhones } from "../fixtures/companyData";

beforeEach(async () => {
  await chrome.storage.local.clear();
});

describe("background messaging", () => {
  it("injects the content script and retries when the active Riskbird tab has no receiver", async () => {
    const sendMessage = vi
      .fn()
      .mockRejectedValueOnce(new Error("Could not establish connection. Receiving end does not exist."))
      .mockResolvedValueOnce({
        type: "capture.currentPage.result",
        ok: true,
        data: activeCompanyWithTwoPhones,
      });
    const executeScript = vi.fn().mockResolvedValue([]);

    Object.assign(chrome, {
      tabs: {
        query: vi.fn().mockResolvedValue([
          {
            id: 42,
            url: "https://www.riskbird.com/ent/example.html?entid=abc",
          },
        ]),
        sendMessage,
      },
      scripting: {
        executeScript,
      },
    });

    const response = await handleExtensionMessage({ type: "capture.currentPage.request" });

    expect(response).toMatchObject({ ok: true, type: "capture.currentPage.result" });
    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: 42 },
      files: ["assets/content.js"],
    });
    expect(sendMessage).toHaveBeenCalledTimes(2);
    await expect(readCaptures()).resolves.toEqual([activeCompanyWithTwoPhones]);
  });

  it("returns a page-type error before messaging non-Riskbird pages", async () => {
    const sendMessage = vi.fn();

    Object.assign(chrome, {
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 42, url: "https://example.com/" }]),
        sendMessage,
      },
      scripting: {
        executeScript: vi.fn(),
      },
    });

    const response = await handleExtensionMessage({ type: "capture.currentPage.request" });

    expect(response).toEqual({
      type: "capture.currentPage.result",
      ok: false,
      error: "当前页面不是风鸟企业详情页或中注协企业数据库快照页",
    });
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
