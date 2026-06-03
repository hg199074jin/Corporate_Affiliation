import { expandRiskbirdPhoneMenus, extractRiskbirdCompany, prepareRiskbirdDynamicSections } from "./riskbirdExtractor";

const markerId = "corporate-affiliation-extension-content";

if (!document.getElementById(markerId)) {
  const marker = document.createElement("div");
  marker.id = markerId;
  marker.hidden = true;
  marker.dataset.extensionReady = "true";
  document.documentElement.appendChild(marker);
}

export function isRiskbirdCompanyDetailPage(url = window.location.href): boolean {
  try {
    const parsedUrl = new URL(url);
    return parsedUrl.hostname === "www.riskbird.com" && parsedUrl.pathname.includes("/ent/");
  } catch {
    return false;
  }
}

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "capture.currentPage.request") {
      return false;
    }

    if (!isRiskbirdCompanyDetailPage()) {
      sendResponse({
        type: "capture.currentPage.result",
        ok: false,
        error: "当前页面不是风险鸟企业详情页",
      });
      return false;
    }

    prepareRiskbirdDynamicSections(document)
      .then(() => expandRiskbirdPhoneMenus(document))
      .then(() => {
        sendResponse({
          type: "capture.currentPage.result",
          ok: true,
          data: extractRiskbirdCompany(document),
        });
      })
      .catch((error) => {
        sendResponse({
          type: "capture.currentPage.result",
          ok: false,
          error: error instanceof Error ? error.message : "采集失败",
        });
      });

    return true;
  });
}
