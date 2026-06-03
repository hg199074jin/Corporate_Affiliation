import * as XLSX from "xlsx";
import { addCapture, clearCaptures, generateComparison, getCurrentState, openDetail } from "./session";
import { readHistory } from "./storage";
import { buildComparisonWorkbook } from "../shared/excel";
import type { CaptureCurrentPageResult, ExtensionRequest, ExtensionResult } from "../shared/types";

export async function handleExtensionMessage(message: ExtensionRequest): Promise<ExtensionResult | CaptureCurrentPageResult> {
  switch (message.type) {
    case "capture.currentPage.request":
      return captureCurrentTab();

    case "capture.update": {
      const state = await addCapture(message.capture);
      return { type: "capture.update.result", ok: true, data: { captures: state.captures } };
    }

    case "captures.list": {
      const state = await getCurrentState();
      return { type: "captures.list.result", ok: true, data: { captures: state.captures } };
    }

    case "captures.clear": {
      const state = await clearCaptures();
      return { type: "captures.clear.result", ok: true, data: { captures: state.captures } };
    }

    case "comparison.generate": {
      const data = await generateComparison();
      return { type: "comparison.generate.result", ok: true, data };
    }

    case "history.list": {
      const records = await readHistory();
      return { type: "history.list.result", ok: true, data: { records } };
    }

    case "history.get": {
      const records = await readHistory();
      return {
        type: "history.get.result",
        ok: true,
        data: { record: records.find((record) => record.id === message.recordId) ?? null },
      };
    }

    case "detail.open": {
      const data = await openDetail(message.recordId);
      return { type: "detail.open.result", ok: true, data };
    }

    case "export.excel": {
      const records = await readHistory();
      const record = records.find((item) => item.id === message.recordId);
      if (!record) {
        return { type: "export.excel.result", ok: false, error: "未找到可导出的比对记录" };
      }

      const workbook = buildComparisonWorkbook(record.result);
      const base64 = XLSX.write(workbook, { bookType: "xlsx", type: "base64" }) as string;
      return {
        type: "export.excel.result",
        ok: true,
        data: {
          filename: `${sanitizeFilename(record.title)}-${record.createdAt}.xlsx`,
          dataUrl: `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${base64}`,
        },
      };
    }

    default:
      return assertNever(message satisfies never);
  }
}

export function registerMessageRouter(): void {
  chrome.runtime.onMessage.addListener((message: ExtensionRequest, _sender, sendResponse) => {
    handleExtensionMessage(message)
      .then(sendResponse)
      .catch((error) => {
        sendResponse({
          type: `${message?.type ?? "unknown"}.result`,
          ok: false,
          error: error instanceof Error ? error.message : "消息处理失败",
        });
      });

    return true;
  });
}

async function captureCurrentTab(): Promise<CaptureCurrentPageResult> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    return { type: "capture.currentPage.result", ok: false, error: "未找到当前标签页" };
  }

  if (!isRiskbirdCompanyDetailUrl(tab.url)) {
    return { type: "capture.currentPage.result", ok: false, error: "当前页面不是风险鸟企业详情页" };
  }

  let response: CaptureCurrentPageResult;
  try {
    response = await sendCaptureRequestToTab(tab.id);
  } catch (error) {
    if (!isMissingContentScriptError(error) || !chrome.scripting?.executeScript) {
      return formatTabCommunicationError(error);
    }

    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["assets/content.js"],
      });
      response = await sendCaptureRequestToTab(tab.id);
    } catch (retryError) {
      return formatTabCommunicationError(retryError);
    }
  }

  if (response?.ok) {
    await addCapture(response.data);
  }

  return response;
}

async function sendCaptureRequestToTab(tabId: number): Promise<CaptureCurrentPageResult> {
  return (await chrome.tabs.sendMessage(tabId, { type: "capture.currentPage.request" })) as CaptureCurrentPageResult;
}

function isRiskbirdCompanyDetailUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }

  try {
    const parsedUrl = new URL(url);
    return parsedUrl.hostname === "www.riskbird.com" && parsedUrl.pathname.includes("/ent/");
  } catch {
    return false;
  }
}

function isMissingContentScriptError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("Receiving end does not exist") || message.includes("Could not establish connection");
}

function formatTabCommunicationError(error: unknown): CaptureCurrentPageResult {
  return {
    type: "capture.currentPage.result",
    ok: false,
    error: `无法与当前页面通信：${error instanceof Error ? error.message : "未知错误"}`,
  };
}

function assertNever(value: never): never {
  throw new Error(`Unsupported message: ${JSON.stringify(value)}`);
}

const FALLBACK_FILENAME = "企业关联比对";
const WINDOWS_RESERVED_NAMES = new Set([
  "CON", "PRN", "AUX", "NUL",
  "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
  "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
]);
const CONTROL_CHAR_PATTERN = new RegExp("[\\u0000-\\u001F\\u007F]", "g");
const ILLEGAL_FILENAME_PATTERN = /[\\/:*?"<>|]/g;

function sanitizeFilename(value: string): string {
  const stripped = value
    .replace(CONTROL_CHAR_PATTERN, "")
    .replace(ILLEGAL_FILENAME_PATTERN, "_")
    .replace(/\.xlsx$/i, "")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 80);
  const safe = WINDOWS_RESERVED_NAMES.has(stripped.toUpperCase()) ? `_${stripped}` : stripped;
  return safe || FALLBACK_FILENAME;
}
