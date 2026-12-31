import { isRiskbirdCompanyDetailUrl } from "../shared/riskbird";
import { isCicpaCompanyDetailUrl } from "../shared/cicpa";
import type { CompanyCapture, ModuleCaptureStatus } from "../shared/types";
import { captureCicpaCompany } from "./cicpaExtractor";
import {
  activateRiskbirdBasicTab,
  collectRiskbirdBasicPagedModules,
  collectRiskbirdBusinessInfo,
} from "./riskbirdV2Extractor";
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

function preferCollected<T>(
  existing: T[] | undefined,
  incoming: T[] | undefined,
  status: ModuleCaptureStatus | undefined,
): T[] | undefined {
  if (!Array.isArray(incoming)) {
    return existing;
  }
  const current = existing ?? [];
  if (incoming.length >= current.length || status?.state === "empty" || status?.state === "loaded") {
    return incoming;
  }
  return existing;
}

function applyCaptureFields(capture: CompanyCapture, fields: Partial<CompanyCapture>): void {
  const status = fields.moduleStatus ?? {};
  capture.shareholderDetails = preferCollected(
    capture.shareholderDetails,
    fields.shareholderDetails,
    status.shareholders,
  );
  if (capture.shareholderDetails && capture.shareholderDetails.length > 0) {
    capture.shareholders = Array.from(new Set(capture.shareholderDetails.map((item) => item.name).filter(Boolean)));
  }
  capture.actualControllers = preferCollected(
    capture.actualControllers,
    fields.actualControllers,
    status.actualControllers,
  );
  capture.beneficialOwners = preferCollected(
    capture.beneficialOwners,
    fields.beneficialOwners,
    status.beneficialOwners,
  );
  capture.beneficialShareholders = preferCollected(
    capture.beneficialShareholders,
    fields.beneficialShareholders,
    status.beneficialShareholders,
  );
  capture.executives = preferCollected(capture.executives, fields.executives, status.executives) ?? [];
  capture.outboundInvestments = preferCollected(
    capture.outboundInvestments,
    fields.outboundInvestments,
    status.outboundInvestments,
  );
  capture.branches = preferCollected(capture.branches, fields.branches, status.branches);
  capture.groupAffiliations = preferCollected(
    capture.groupAffiliations,
    fields.groupAffiliations,
    status.groupAffiliations,
  );
  capture.partners = preferCollected(capture.partners, fields.partners, status.partners);
  capture.biddingRecords = preferCollected(
    capture.biddingRecords,
    fields.biddingRecords,
    status.biddingRecords,
  );
  capture.administrativeLicenses = preferCollected(
    capture.administrativeLicenses,
    fields.administrativeLicenses,
    status.administrativeLicenses,
  );
  capture.customers = preferCollected(capture.customers, fields.customers, status.customers);
  capture.recruitmentRecords = preferCollected(
    capture.recruitmentRecords,
    fields.recruitmentRecords,
    status.recruitmentRecords,
  );
  capture.qualificationCertificates = preferCollected(
    capture.qualificationCertificates,
    fields.qualificationCertificates,
    status.qualificationCertificates,
  );
  capture.annualReportLinks = preferCollected(
    capture.annualReportLinks,
    fields.annualReportLinks,
    status.annualReportLinks,
  );
}

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "capture.currentPage.request") {
      return false;
    }

    if (isCicpaCompanyDetailUrl(window.location.href)) {
      captureCicpaCompany(document)
        .then((capture) => {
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
            error: error instanceof Error ? error.message : "中注协企业快照采集失败",
          });
        });
      return true;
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
      .then(() => prepareRiskbirdDynamicSections(document, 120, 1500))
      .then(() => expandRiskbirdPhoneMenus(document))
      .then(() => collectRiskbirdPersonnelChanges(document))
      .then(async (personnelChanges) => {
        const capture = extractRiskbirdCompany(document, Date.now(), personnelChanges);
        if (personnelChanges.coverage) {
          capture.moduleStatus = { ...(capture.moduleStatus ?? {}), changeRecords: personnelChanges.coverage };
        }
        const captureOptions = {
          prefetchReload: true,
          prefetchWaitMs: 8000,
          shortReadyTimeoutMs: 1200,
        };
        const basic = await collectRiskbirdBasicPagedModules(document, 300, captureOptions);
        applyCaptureFields(capture, basic.fields);
        const supplement = await collectRiskbirdBusinessInfo(document, 300, captureOptions);
        applyCaptureFields(capture, supplement.fields);
        if (basic.fields.moduleStatus) {
          capture.moduleStatus = { ...(capture.moduleStatus ?? {}), ...basic.fields.moduleStatus };
        }
        if (supplement.fields.moduleStatus) {
          capture.moduleStatus = { ...(capture.moduleStatus ?? {}), ...supplement.fields.moduleStatus };
        }
        capture.warnings = Array.from(
          new Set([...capture.warnings, ...basic.warnings, ...supplement.warnings]),
        );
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
