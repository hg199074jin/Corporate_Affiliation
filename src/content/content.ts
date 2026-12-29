import { isRiskbirdCompanyDetailUrl } from "../shared/riskbird";
import { activateRiskbirdBasicTab, collectRiskbirdBusinessInfo } from "./riskbirdV2Extractor";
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

    activateRiskbirdBasicTab(document)
      .then(() => prepareRiskbirdDynamicSections(document))
      .then(() => expandRiskbirdPhoneMenus(document))
      .then(() => collectRiskbirdPersonnelChanges(document))
      .then(async (personnelChanges) => {
        const capture = extractRiskbirdCompany(document, Date.now(), personnelChanges);
        const supplement = await collectRiskbirdBusinessInfo(document);
        capture.biddingRecords =
          supplement.fields.biddingRecords && supplement.fields.biddingRecords.length > 0
            ? supplement.fields.biddingRecords
            : capture.biddingRecords;
        capture.administrativeLicenses =
          supplement.fields.administrativeLicenses && supplement.fields.administrativeLicenses.length > 0
            ? supplement.fields.administrativeLicenses
            : capture.administrativeLicenses;
        capture.customers =
          supplement.fields.customers && supplement.fields.customers.length > 0
            ? supplement.fields.customers
            : capture.customers;
        capture.annualReportLinks =
          supplement.fields.annualReportLinks && supplement.fields.annualReportLinks.length > 0
            ? supplement.fields.annualReportLinks
            : capture.annualReportLinks;
        if (supplement.fields.moduleStatus) {
          capture.moduleStatus = { ...(capture.moduleStatus ?? {}), ...supplement.fields.moduleStatus };
        }
        capture.warnings = Array.from(new Set([...capture.warnings, ...supplement.warnings]));
        sendResponse({
          type: "capture.currentPage.result",
          ok: true,
          data: capture,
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
