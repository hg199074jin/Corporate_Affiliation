import { isRiskbirdCompanyDetailUrl } from "../shared/riskbird";
import {
  collectRiskbirdPersonnelChanges,
  expandRiskbirdPhoneMenus,
  extractRiskbirdCompany,
  prepareRiskbirdDynamicSections,
} from "./riskbirdExtractor";

const markerId = "corporate-affiliation-extension-content";

if (!document.getElementById(markerId)) {
  const marker = document.createElement("div");
  marker.id = markerId;
  marker.hidden = true;
  marker.dataset.extensionReady = "true";
  document.documentElement.appendChild(marker);
}

export function isRiskbirdCompanyDetailPage(url = window.location.href): boolean {
  return isRiskbirdCompanyDetailUrl(url);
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
      .then(() => collectRiskbirdPersonnelChanges(document))
      .then((personnelChanges) => {
        sendResponse({
          type: "capture.currentPage.result",
          ok: true,
          data: extractRiskbirdCompany(document, Date.now(), personnelChanges),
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
