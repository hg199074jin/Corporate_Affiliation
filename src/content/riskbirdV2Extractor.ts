import type {
  ActualControllerInfo,
  AdministrativeLicense,
  AddressRecord,
  AnnualReportLink,
  BeneficialOwnerInfo,
  BeneficialShareholderInfo,
  BiddingRecord,
  BranchInfo,
  CaptureState,
  CompanyCapture,
  CustomerRecord,
  EquityInvestment,
  GroupAffiliation,
  ModuleCaptureStatus,
  PartnerInfo,
  QualificationCertificate,
  RecruitmentRecord,
  ShareholderDetail,
  ShareholderEntityType,
} from "../shared/types";
import { CORE_COVERAGE_MODULES } from "../shared/coverage";
import { classifyAddressCandidate } from "../shared/address";

interface TableData {
  headers: string[];
  rows: string[][];
  links?: Array<Array<string | null>>;
}

export type RiskbirdPagedModuleKey =
  | "shareholders"
  | "actualControllers"
  | "beneficialOwners"
  | "beneficialShareholders"
  | "executives"
  | "outboundInvestments"
  | "branches"
  | "groupAffiliations"
  | "partners"
  | "biddingRecords"
  | "administrativeLicenses"
  | "customers"
  | "recruitmentRecords"
  | "qualificationCertificates";

export interface RiskbirdMenuCount {
  expected: number | null;
  rawCount: string | null;
  disabled: boolean;
}

export interface RiskbirdPagedCollectOptions {
  maxPages?: number;
  readyTimeoutMs?: number;
  reloadOnSkeleton?: boolean;
  naturalWaitMs?: number;
  prefetchReload?: boolean;
  prefetchWaitMs?: number;
  shortReadyTimeoutMs?: number;
}

const DEFAULT_MAX_PAGES = 50;
const RESTRICTED_PATTERN = /(解锁查看权限|暂无查看权限|登录后查看|开通会员|升级会员|VIP专享|权限不足)/;
const MODULE_LABELS: Record<RiskbirdPagedModuleKey, string> = {
  shareholders: "股东信息",
  actualControllers: "实际控制人",
  beneficialOwners: "受益所有人",
  beneficialShareholders: "受益股东",
  executives: "高级职员",
  outboundInvestments: "对外投资",
  branches: "分支机构",
  groupAffiliations: "所属集团",
  partners: "合伙人",
  biddingRecords: "招投标",
  administrativeLicenses: "行政许可",
  customers: "客户",
  recruitmentRecords: "招聘信息",
  qualificationCertificates: "资质证书",
};
const BASIC_MODULE_KEYS: RiskbirdPagedModuleKey[] = [
  "shareholders",
  "actualControllers",
  "beneficialOwners",
  "beneficialShareholders",
  "executives",
  "outboundInvestments",
  "branches",
  "groupAffiliations",
  "partners",
];
const BUSINESS_MODULE_KEYS: RiskbirdPagedModuleKey[] = [
  "biddingRecords",
  "administrativeLicenses",
  "customers",
  "recruitmentRecords",
  "qualificationCertificates",
];

export function extractRiskbirdV2Fields(
  document: Document,
  pageText: string,
  currentAddress: string | null,
  retainedChanges: Array<{ date: string; item: string; before: string; after: string }>,
): Partial<CompanyCapture> {
  const tables = collectTables(document);
  const shareholderDetails = extractShareholderDetails(document, tables);
  const actualControllers = extractActualControllers(tables);
  const beneficialOwners = extractBeneficialOwners(tables);
  const beneficialShareholders = extractBeneficialShareholders(tables);
  const outboundInvestments = extractOutboundInvestments(tables);
  const branches = extractBranches(tables);
  const groupAffiliations = extractGroupAffiliations(tables);
  const partners = extractPartners(tables);
  const biddingRecords = extractBiddingRecords(tables);
  const administrativeLicenses = extractAdministrativeLicenses(tables);
  const customers = extractCustomers(tables);
  const recruitmentRecords = extractRecruitmentRecords(tables);
  const qualificationCertificates = extractQualificationCertificates(tables);
  const annualReportLinks = extractAnnualReportLinks(document);
  const creditCode =
    extractValueByLabel(document, ["统一社会信用代码"]) || pageText.match(/统一社会信用代码[：:\s]*([0-9A-Z]{18})/)?.[1] || null;
  const companyType = extractValueByLabel(document, ["企业类型"]) || null;
  const registeredCapital = extractValueByLabel(document, ["注册资本"]) || null;
  const businessScope =
    extractValueByLabel(document, ["经营范围", "经营业务范围", "业务范围"]) || null;
  const formerNameText = extractValueByLabel(document, ["曾用名"]);
  const formerNames = formerNameText && !/^(暂无|无|-)$/.test(formerNameText) ? [formerNameText] : [];
  const communicationAddress = extractValueByLabel(document, ["通信地址"]);
  const businessAddress = extractValueByLabel(document, ["经营场所", "经营地址"]);
  const addressRecords = buildAddressRecords(currentAddress, retainedChanges, communicationAddress, businessAddress);

  return {
    creditCode,
    companyType,
    registeredCapital,
    businessScope,
    formerNames,
    shareholderDetails,
    actualControllers,
    beneficialOwners,
    beneficialShareholders,
    outboundInvestments,
    branches,
    groupAffiliations,
    addressRecords,
    biddingRecords,
    administrativeLicenses,
    customers,
    recruitmentRecords,
    qualificationCertificates,
    annualReportLinks,
    partners,
    moduleStatus: {
      shareholders: statusOf(shareholderDetails.length, "股东信息"),
      actualControllers: statusOf(actualControllers.length, "实际控制人"),
      beneficialOwners: statusOf(beneficialOwners.length, "受益所有人"),
      beneficialShareholders: statusOf(beneficialShareholders.length, "受益股东"),
      outboundInvestments: statusOf(outboundInvestments.length, "对外投资"),
      branches: statusOf(branches.length, "分支机构"),
      groupAffiliations: statusOf(groupAffiliations.length, "所属集团"),
      biddingRecords: statusOf(biddingRecords.length, "招投标"),
      administrativeLicenses: statusOf(administrativeLicenses.length, "行政许可"),
      customers: statusOf(customers.length, "客户"),
      recruitmentRecords: statusOf(recruitmentRecords.length, "招聘信息"),
      qualificationCertificates: statusOf(qualificationCertificates.length, "资质证书"),
      annualReportLinks: statusOf(annualReportLinks.length, "企业年报"),
    },
  };
}

export async function collectRiskbirdBusinessInfo(
  document: Document,
  waitMs = 300,
  options: RiskbirdPagedCollectOptions = {},
): Promise<{ fields: Partial<CompanyCapture>; warnings: string[] }> {
  const warnings: string[] = [];
  const tabs = Array.from(document.querySelectorAll<HTMLElement>(".info-tabs-top .info-tabs-item"));
  const targetTab = tabs.find((tab) => cleanText(tab.textContent).startsWith("经营信息"));
  if (!targetTab) {
    return { fields: {}, warnings };
  }
  const originalTab =
    tabs.find((tab) => cleanText(tab.className).includes("info-tabs-item-checked")) ??
    tabs.find((tab) => cleanText(tab.textContent).startsWith("基本信息")) ??
    tabs[0] ??
    null;
  const view = document.defaultView;
  const originalScrollX = view?.scrollX ?? 0;
  const originalScrollY = view?.scrollY ?? 0;
  const alreadyActive = cleanText(targetTab.className).includes("info-tabs-item-checked");

  if (!alreadyActive) {
    targetTab.click();
    await sleep(waitMs);
  }
  if (waitMs > 0) {
    const ratios = [0.35, 0.6, 0.85, 1];
    for (const ratio of ratios) {
      const scrollHeight = Math.max(
        document.documentElement?.scrollHeight ?? 0,
        document.body?.scrollHeight ?? 0,
      );
      view?.scrollTo(0, Math.round(scrollHeight * ratio));
      await sleep(Math.max(120, Math.min(waitMs, 300)));
    }
    await waitForBusinessReady(
      document,
      options.prefetchReload
        ? Math.min(800, Math.max(300, waitMs * 2))
        : Math.max(2500, waitMs * 8),
    );
  }
  const rendered = businessPageRendered(document);
  if (waitMs > 0 && !rendered) {
    warnings.push("经营信息页签数据未返回或仍在加载，招投标/行政许可/客户/年报链接可能不完整");
  }
  const menuCounts = readRiskbirdMenuCounts(document);
  const maxPages = resolveMaxPages(options);
  let effectiveOptions = options;
  let readyTimeoutMs =
    waitMs > 0 ? options.readyTimeoutMs ?? Math.max(2000, waitMs * 8) : 0;
  if (waitMs > 0 && options.prefetchReload) {
    const triggered = triggerModuleReloads(document, BUSINESS_MODULE_KEYS);
    await waitForReloadedModules(document, Array.from(triggered), options.prefetchWaitMs ?? 8000, waitMs);
    effectiveOptions = {
      ...options,
      reloadOnSkeleton: false,
      readyTimeoutMs: options.shortReadyTimeoutMs ?? 1200,
    };
    readyTimeoutMs = effectiveOptions.readyTimeoutMs ?? 1200;
  }
  const results: Partial<Record<RiskbirdPagedModuleKey, { items: unknown[]; status: ModuleCaptureStatus }>> = {};

  for (const key of BUSINESS_MODULE_KEYS) {
    const label = MODULE_LABELS[key];
    const menu = menuCounts.get(label);
    let box = findModuleContainer(document, key);
    if (!box && menu && (menu.expected === null || menu.expected > 0)) {
      box = await waitForElement(
        () => findModuleContainer(document, key),
        readyTimeoutMs,
      );
    }
    if (!box) {
      const status = moduleStatusWithoutContainer(label, menu, rendered || !menu);
      results[key] = { items: [], status };
      if (shouldWarnForCoverage(status, key)) {
        warnings.push(describeCoverageGap(label, status));
      }
      continue;
    }
    const collected = await collectPagedModule(
      document,
      box,
      key,
      menu,
      label,
      waitMs,
      maxPages,
      effectiveOptions,
    );
    results[key] = collected;
    if (shouldWarnForCoverage(collected.status, key)) {
      warnings.push(describeCoverageGap(label, collected.status));
    }
  }

  const annualReportLinks = extractAnnualReportLinks(document);
  const annualStatus = buildYearReportStatus(annualReportLinks, menuCounts.get("企业年报"), rendered);
  if (shouldWarnForCoverage(annualStatus, "annualReportLinks")) {
    warnings.push(describeCoverageGap("企业年报", annualStatus));
  }

  if (!alreadyActive && originalTab) {
    originalTab.click();
    await sleep(waitMs);
  }
  view?.scrollTo(originalScrollX, originalScrollY);
  return {
    fields: {
      biddingRecords: results.biddingRecords?.items as BiddingRecord[] | undefined,
      administrativeLicenses: results.administrativeLicenses?.items as AdministrativeLicense[] | undefined,
      customers: results.customers?.items as CustomerRecord[] | undefined,
      recruitmentRecords: results.recruitmentRecords?.items as RecruitmentRecord[] | undefined,
      qualificationCertificates: results.qualificationCertificates?.items as QualificationCertificate[] | undefined,
      annualReportLinks,
      moduleStatus: {
        biddingRecords: results.biddingRecords!.status,
        administrativeLicenses: results.administrativeLicenses!.status,
        customers: results.customers!.status,
        recruitmentRecords: results.recruitmentRecords!.status,
        qualificationCertificates: results.qualificationCertificates!.status,
        annualReportLinks: annualStatus,
      },
    },
    warnings: Array.from(new Set(warnings)),
  };
}

export async function collectRiskbirdBasicPagedModules(
  document: Document,
  waitMs = 300,
  options: RiskbirdPagedCollectOptions = {},
): Promise<{ fields: Partial<CompanyCapture>; warnings: string[] }> {
  const warnings: string[] = [];
  const view = document.defaultView;
  const originalScrollX = view?.scrollX ?? 0;
  const originalScrollY = view?.scrollY ?? 0;
  const menuCounts = readRiskbirdMenuCounts(document);
  const maxPages = resolveMaxPages(options);
  let effectiveOptions = options;
  let readyTimeoutMs =
    waitMs > 0 ? options.readyTimeoutMs ?? Math.max(2000, waitMs * 8) : 0;
  if (waitMs > 0 && options.prefetchReload) {
    const triggered = triggerModuleReloads(document, BASIC_MODULE_KEYS);
    await waitForReloadedModules(document, Array.from(triggered), options.prefetchWaitMs ?? 8000, waitMs);
    effectiveOptions = {
      ...options,
      reloadOnSkeleton: false,
      readyTimeoutMs: options.shortReadyTimeoutMs ?? 1200,
    };
    readyTimeoutMs = effectiveOptions.readyTimeoutMs ?? 1200;
  }
  const results: Partial<Record<RiskbirdPagedModuleKey, { items: unknown[]; status: ModuleCaptureStatus }>> = {};
  const pageRendered = Boolean(document.querySelector("table.xs-descriptions-box")) || menuCounts.size > 0;

  for (const key of BASIC_MODULE_KEYS) {
    const label = MODULE_LABELS[key];
    const menu = menuCounts.get(label);
    let box = findModuleContainer(document, key);
    if (!box && menu && (menu.expected === null || menu.expected > 0)) {
      box = await waitForElement(
        () => findModuleContainer(document, key),
        readyTimeoutMs,
      );
    }
    if (!box) {
      const status = moduleStatusWithoutContainer(label, menu, pageRendered);
      results[key] = { items: [], status };
      if (key !== "executives" && shouldWarnForCoverage(status, key)) {
        warnings.push(describeCoverageGap(label, status));
      }
      continue;
    }
    const collected = await collectPagedModule(
      document,
      box,
      key,
      menu,
      label,
      waitMs,
      maxPages,
      effectiveOptions,
    );
    results[key] = collected;
    if (key !== "executives" && shouldWarnForCoverage(collected.status, key)) {
      warnings.push(describeCoverageGap(label, collected.status));
    }
  }

  let executiveItems = results.executives?.items as Array<{ name: string; role: string | null }> | undefined;
  const basicExecutiveStatus = results.executives!.status;
  let executiveStatus: ModuleCaptureStatus = basicExecutiveStatus;
  const listed = await collectRiskbirdListedExecutives(document, waitMs, effectiveOptions);
  if (listed) {
    const basicItems = executiveItems ?? [];
    const merged = dedupeBy(
      [...basicItems, ...listed.items],
      (item) => `${item.name}|${item.role ?? ""}`,
    );
    executiveItems = merged;
    const listedStatus = listed.status;
    const completeState = (status: ModuleCaptureStatus): boolean =>
      (status.state === "loaded" || status.state === "empty") &&
      (status.expected === null || status.collected >= status.expected);
    const basicComplete = completeState(basicExecutiveStatus);
    const listedComplete = completeState(listedStatus);
    const expectedValues = [basicExecutiveStatus.expected, listedStatus.expected].filter(
      (value): value is number => value !== null,
    );
    const combinedExpected = expectedValues.length > 0 ? Math.max(...expectedValues) : null;
    const combinedComplete =
      basicComplete && listedComplete && (combinedExpected === null || merged.length >= combinedExpected);
    const sourceSummary = `基本信息高级职员(${basicExecutiveStatus.state}，已采${basicExecutiveStatus.collected}${basicExecutiveStatus.expected !== null ? `/${basicExecutiveStatus.expected}` : ""}条) / 上市信息企业高管(${listedStatus.state}，已采${listedStatus.collected}${listedStatus.expected !== null ? `/${listedStatus.expected}` : ""}条)`;
    if (combinedComplete) {
      executiveStatus = {
        state: merged.length === 0 ? "empty" : "loaded",
        expected: combinedExpected,
        collected: merged.length,
        pages: null,
        visitedPages: 0,
        timeRange: null,
        retryable: false,
        note: `${sourceSummary}；两来源均已完整采集并合并去重为${merged.length}条`,
      };
    } else {
      executiveStatus = {
        state: merged.length > 0 ? "partial" : basicExecutiveStatus.state === "timeout" || listedStatus.state === "timeout" ? "timeout" : "unknown",
        expected: combinedExpected,
        collected: merged.length,
        pages: null,
        visitedPages: 0,
        timeRange: null,
        retryable: true,
        note: `${sourceSummary}；两来源未全部完整，已保留${merged.length}条，名单不完整，P04不按完整名单计算`,
      };
    }
  }

  const shareholderDetails = (results.shareholders?.items ?? []) as ShareholderDetail[];
  const shareholders = dedupeBy(shareholderDetails, (item) => item.name).map((item) => item.name);
  const moduleStatus: Record<string, ModuleCaptureStatus> = {};
  for (const key of BASIC_MODULE_KEYS) {
    const status = results[key]!.status;
    if (key === "partners" && status.state === "unknown") {
      continue;
    }
    moduleStatus[key] = status;
  }
  if (executiveStatus) {
    moduleStatus.executives = executiveStatus;
    if (shouldWarnForCoverage(executiveStatus, "executives")) {
      warnings.push(describeCoverageGap("高级职员/企业高管", executiveStatus));
    }
  }
  if (waitMs > 0) {
  view?.scrollTo(originalScrollX, originalScrollY);
  }

  return {
    fields: {
      shareholderDetails,
      shareholders,
      actualControllers: (results.actualControllers?.items ?? []) as ActualControllerInfo[],
      beneficialOwners: (results.beneficialOwners?.items ?? []) as BeneficialOwnerInfo[],
      beneficialShareholders: (results.beneficialShareholders?.items ?? []) as BeneficialShareholderInfo[],
      executives: executiveItems ?? [],
      outboundInvestments: (results.outboundInvestments?.items ?? []) as EquityInvestment[],
      branches: (results.branches?.items ?? []) as BranchInfo[],
      groupAffiliations: (results.groupAffiliations?.items ?? []) as GroupAffiliation[],
      partners: (results.partners?.items ?? []) as PartnerInfo[],
      moduleStatus,
    },
    warnings: Array.from(new Set(warnings)),
  };
}

async function collectRiskbirdListedExecutives(
  document: Document,
  waitMs: number,
  options: RiskbirdPagedCollectOptions,
): Promise<{ items: Array<{ name: string; role: string | null }>; status: ModuleCaptureStatus } | null> {
  const topTabs = Array.from(document.querySelectorAll<HTMLElement>(".info-tabs-top .info-tabs-item"));
  const listedTab = topTabs.find((tab) => cleanText(tab.textContent).startsWith("上市信息"));
  if (!listedTab) {
    return null;
  }
  const originalTab =
    topTabs.find((tab) => cleanText(tab.className).includes("info-tabs-item-checked")) ??
    topTabs.find((tab) => cleanText(tab.textContent).startsWith("基本信息")) ??
    null;
  if (!cleanText(listedTab.className).includes("info-tabs-item-checked")) {
    listedTab.click();
    await sleep(waitMs);
  }
  const menuCounts = readRiskbirdMenuCounts(document);
  const label = "企业高管";
  const box = await waitForElement(
    () => findListedExecutivesContainer(document),
    waitMs > 0 ? Math.max(2000, waitMs * 8) : 0,
  );
  let collected: { items: Array<{ name: string; role: string | null }>; status: ModuleCaptureStatus };
  if (!box) {
    collected = {
      items: [],
      status: moduleStatusWithoutContainer(label, menuCounts.get(label), true),
    };
  } else {
    const result = await collectPagedModule(
      document,
      box,
      "executives",
      menuCounts.get(label),
      label,
      waitMs,
      resolveMaxPages(options),
    );
    collected = {
      items: result.items as Array<{ name: string; role: string | null }>,
      status: result.status,
    };
  }
  if (originalTab && !cleanText(originalTab.className).includes("info-tabs-item-checked")) {
    originalTab.click();
    await sleep(waitMs);
  }
  return collected;
}

export async function activateRiskbirdBasicTab(document: Document, waitMs = 300): Promise<boolean> {
  const tabs = Array.from(document.querySelectorAll<HTMLElement>(".info-tabs-top .info-tabs-item"));
  const basicTab = tabs.find((tab) => cleanText(tab.textContent).startsWith("基本信息"));
  if (!basicTab) {
    return false;
  }
  const active = cleanText(basicTab.className).includes("info-tabs-item-checked");
  if (!active) {
    basicTab.click();
    await sleep(waitMs);
  }
  if (waitMs > 0) {
    const deadline = Date.now() + Math.max(2000, waitMs * 8);
    while (Date.now() < deadline) {
      if (basicInfoGridLoaded(document)) {
        return true;
      }
      await sleep(120);
    }
  }
  return basicInfoGridLoaded(document);
}

function basicInfoGridLoaded(document: Document): boolean {
  if (document.querySelector("table.xs-descriptions-box")) {
    return true;
  }
  return Array.from(document.querySelectorAll("th, td")).some(
    (cell) => cleanText(cell.textContent) === "统一社会信用代码",
  );
}

async function waitForBusinessReady(document: Document, timeoutMs: number): Promise<void> {
  if (timeoutMs <= 0) {
    return;
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (businessPageRendered(document) && !businessTablesPending(document)) {
      return;
    }
    await sleep(120);
  }
}

function businessPageRendered(document: Document): boolean {
  const titles = Array.from(document.querySelectorAll(".xs-data-module-header-title")).map((element) =>
    cleanText(element.textContent),
  );
  return titles.some((title) => /企业年报|招投标|行政许可|客户/.test(title));
}

function businessTablesPending(document: Document): boolean {
  for (const table of Array.from(document.querySelectorAll("table"))) {
    const headers = Array.from(table.querySelectorAll("thead th")).map((cell) => cleanText(cell.textContent));
    if (!headers.some((header) => /公告标题|客户名称|许可文件编号|许可文件名称/.test(header))) {
      continue;
    }
    if (table.querySelectorAll("tbody tr .xs-skeleton").length > 0) {
      return true;
    }
    const rows = Array.from(table.querySelectorAll("tbody tr"));
    if (rows.length === 0 || rows.every((row) => cleanText(row.textContent).length === 0)) {
      return true;
    }
  }
  return false;
}

function sleep(waitMs: number): Promise<void> {
  return waitMs > 0 ? new Promise((resolve) => setTimeout(resolve, waitMs)) : Promise.resolve();
}

export function readRiskbirdMenuCounts(document: Document): Map<string, RiskbirdMenuCount> {
  const counts = new Map<string, RiskbirdMenuCount>();
  for (const item of Array.from(document.querySelectorAll(".info-tabs-menu-column-item"))) {
    const text = cleanText(item.textContent);
    if (!text) {
      continue;
    }
    const disabled = cleanText(item.className).split(/\s+/).includes("disabled");
    const match = text.match(/^(.*?)\s+(\d+\+?|\d+)$/);
    const label = match ? cleanText(match[1]) : text;
    const rawCount = match ? match[2] : null;
    const expected = rawCount && /^\d+$/.test(rawCount) ? Number(rawCount) : null;
    if (label) {
      counts.set(label, { expected, rawCount, disabled });
    }
  }
  return counts;
}

function resolveMaxPages(options: RiskbirdPagedCollectOptions): number {
  const value = options.maxPages;
  return value && Number.isFinite(value) && value > 0 ? Math.floor(value) : DEFAULT_MAX_PAGES;
}

function detectModuleKey(tables: TableData[]): RiskbirdPagedModuleKey | null {
  const has = (predicate: (headers: string[]) => boolean): boolean => tables.some((table) => predicate(table.headers));
  if (has((headers) => findHeader(headers, [/公告标题/]) >= 0 && findHeader(headers, [/企业角色/]) >= 0)) {
    return "biddingRecords";
  }
  if (
    has(
      (headers) =>
        findHeader(headers, [/招聘职位/]) >= 0 &&
        (findHeader(headers, [/发布日期/]) >= 0 || findHeader(headers, [/薪资/]) >= 0),
    )
  ) {
    return "recruitmentRecords";
  }
  if (
    has(
      (headers) =>
        (findHeader(headers, [/证书编号/]) >= 0 || findHeader(headers, [/证书名称|认证项目/]) >= 0) &&
        (findHeader(headers, [/发证机构/]) >= 0 ||
          findHeader(headers, [/证书状态/]) >= 0 ||
          findHeader(headers, [/认证项目/]) >= 0),
    )
  ) {
    return "qualificationCertificates";
  }
  if (
    has(
      (headers) =>
        findHeader(headers, [/许可文件编号|证书编号|许可证编号/]) >= 0 &&
        findHeader(headers, [/许可文件名称|证书名称/]) >= 0,
    )
  ) {
    return "administrativeLicenses";
  }
  if (has((headers) => findHeader(headers, [/客户名称/]) >= 0 && findHeader(headers, [/合作次数/]) >= 0)) {
    return "customers";
  }
  if (has((headers) => findHeader(headers, [/被投资企业/]) >= 0)) {
    return "outboundInvestments";
  }
  if (has((headers) => findHeader(headers, [/分支机构名称/]) >= 0)) {
    return "branches";
  }
  if (has((headers) => findHeader(headers, [/集团名称/]) >= 0)) {
    return "groupAffiliations";
  }
  if (has((headers) => findHeader(headers, [/受益所有人名称/]) >= 0)) {
    return "beneficialOwners";
  }
  if (has((headers) => findHeader(headers, [/受益股东名称/]) >= 0)) {
    return "beneficialShareholders";
  }
  if (
    has(
      (headers) =>
        findHeader(headers, [/合伙人名称|执行事务合伙人|合伙人姓名/]) >= 0 &&
        !headers.some((header) => /被投资企业|受益所有人|受益股东|股东名称/.test(header)),
    )
  ) {
    return "partners";
  }
  if (
    has((headers) => {
      const nameIndex = findHeader(headers, [/^股东名称$/, /股东名称/]);
      const ratioIndex = findHeader(headers, [/认缴出资比例/, /持股比例/, /出资比例/]);
      const subscribedIndex = findHeader(headers, [/认缴出资额/, /持股数量/]);
      return nameIndex >= 0 && (ratioIndex >= 0 || subscribedIndex >= 0);
    })
  ) {
    return "shareholders";
  }
  if (
    has((headers) => {
      if (headers.length < 2) {
        return false;
      }
      return ["控股股东", "实际控制人", "最终控制人", "实际控制人名称"].includes(headers[1]);
    })
  ) {
    return "actualControllers";
  }
  if (
    has(
      (headers) =>
        findHeader(headers, [/人员姓名/, /高管姓名/]) >= 0 && findHeader(headers, [/^职位$/]) >= 0,
    )
  ) {
    return "executives";
  }
  return null;
}

function findModuleContainer(document: Document, key: RiskbirdPagedModuleKey): Element | null {
  for (const box of Array.from(document.querySelectorAll(".xs-data-module-box"))) {
    if (detectModuleKey(collectTables(box)) === key) {
      return box;
    }
  }
  for (const table of Array.from(document.querySelectorAll("table"))) {
    if (table.closest(".xs-data-module-box")) {
      continue;
    }
    if (detectModuleKey(collectTables(table)) === key) {
      return table;
    }
  }
  return null;
}

function findListedExecutivesContainer(document: Document): Element | null {
  for (const box of Array.from(document.querySelectorAll(".xs-data-module-box"))) {
    const tables = collectTables(box);
    if (
      tables.some(
        (table) =>
          table.headers.some((header) => header.includes("高管姓名")) &&
          table.headers.some((header) => header === "职位"),
      )
    ) {
      return box;
    }
  }
  for (const table of Array.from(document.querySelectorAll("table"))) {
    if (table.closest(".xs-data-module-box")) {
      continue;
    }
    const tables = collectTables(table);
    if (
      tables.some(
        (candidate) =>
          candidate.headers.some((header) => header.includes("高管姓名")) &&
          candidate.headers.some((header) => header === "职位"),
      )
    ) {
      return table;
    }
  }
  return null;
}

async function waitForElement(selector: () => Element | null, timeoutMs: number): Promise<Element | null> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const found = selector();
    if (found) {
      return found;
    }
    if (timeoutMs <= 0 || Date.now() >= deadline) {
      return null;
    }
    await sleep(120);
  }
}

function triggerModuleReloads(document: Document, keys: RiskbirdPagedModuleKey[]): Set<RiskbirdPagedModuleKey> {
  const triggered = new Set<RiskbirdPagedModuleKey>();
  for (const key of keys) {
    const box = findModuleContainer(document, key);
    if (!box || !moduleHasSkeleton(box)) {
      continue;
    }
    const button = findModuleReloadButton(box);
    if (button) {
      button.click();
      triggered.add(key);
    }
  }
  return triggered;
}

async function waitForReloadedModules(
  document: Document,
  keys: RiskbirdPagedModuleKey[],
  timeoutMs: number,
  waitMs: number,
): Promise<void> {
  if (keys.length === 0 || timeoutMs <= 0) {
    return;
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const allReady = keys.every((key) => {
      const box = findModuleContainer(document, key);
      return Boolean(box && !moduleHasSkeleton(box));
    });
    if (allReady) {
      break;
    }
    await sleep(120);
  }
  if (waitMs > 0) {
    await sleep(Math.min(120, waitMs));
  }
}

function extractModuleRows(document: Document, container: Element, key: RiskbirdPagedModuleKey): unknown[] {
  const tables = collectTables(container);
  switch (key) {
    case "shareholders":
      return extractShareholderDetails(document, tables);
    case "actualControllers":
      return extractActualControllers(tables);
    case "beneficialOwners":
      return extractBeneficialOwners(tables);
    case "beneficialShareholders":
      return extractBeneficialShareholders(tables);
    case "executives":
      return extractExecutivesFromTables(tables);
    case "outboundInvestments":
      return extractOutboundInvestments(tables);
    case "branches":
      return extractBranches(tables);
    case "groupAffiliations":
      return extractGroupAffiliations(tables);
    case "partners":
      return extractPartners(tables);
    case "biddingRecords":
      return extractBiddingRecords(tables);
    case "administrativeLicenses":
      return extractAdministrativeLicenses(tables);
    case "customers":
      return extractCustomers(tables);
    case "recruitmentRecords":
      return extractRecruitmentRecords(tables);
    case "qualificationCertificates":
      return extractQualificationCertificates(tables);
    default:
      return [];
  }
}

function moduleDedupeKey(key: RiskbirdPagedModuleKey, item: unknown): string {
  const row = item as Record<string, unknown>;
  switch (key) {
    case "shareholders":
      return `${row.name ?? ""}|${row.ratioText ?? ""}|${row.subscribedAmount ?? ""}`;
    case "actualControllers":
      return `${row.sourceSection ?? ""}|${row.name ?? ""}`;
    case "beneficialOwners":
      return `${row.name ?? ""}`;
    case "beneficialShareholders":
      return `${row.name ?? ""}|${row.benefitRatio ?? ""}`;
    case "executives":
      return `${row.name ?? ""}|${row.role ?? ""}`;
    case "outboundInvestments":
      return `${row.companyName ?? ""}`;
    case "branches":
      return `${row.name ?? ""}`;
    case "groupAffiliations":
      return `${row.groupName ?? ""}`;
    case "partners":
      return `${row.name ?? ""}|${row.role ?? ""}`;
    case "biddingRecords":
      return `${row.announcementId ?? row.detailUrl ?? ""}|${row.title ?? ""}|${row.tenderer ?? ""}|${row.date ?? ""}`;
    case "administrativeLicenses":
      return `${row.certificateNo ?? ""}|${row.name ?? ""}`;
    case "customers":
      return `${row.customerName ?? ""}|${row.date ?? ""}`;
    case "recruitmentRecords":
      return `${row.position ?? ""}|${row.publishDate ?? ""}|${row.location ?? ""}|${row.salary ?? ""}`;
    case "qualificationCertificates":
      return `${row.certificateNo ?? ""}|${row.name ?? ""}`;
    default:
      return "";
  }
}

function moduleDates(key: RiskbirdPagedModuleKey, item: unknown): string[] {
  const row = item as Record<string, unknown>;
  const value = (field: string): string[] => (typeof row[field] === "string" ? [row[field] as string] : []);
  switch (key) {
    case "shareholders":
      return value("subscribedDate");
    case "outboundInvestments":
    case "branches":
      return value("establishmentDate");
    case "administrativeLicenses":
      return [...value("validFrom"), ...value("validTo")];
    case "biddingRecords":
    case "customers":
      return value("date");
    case "recruitmentRecords":
      return value("publishDate");
    case "qualificationCertificates":
      return [...value("issueDate"), ...value("validTo")];
    default:
      return [];
  }
}

function normalizeRangeDate(value: string): string | null {
  const match = value.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!match) {
    return null;
  }
  return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

function computeTimeRange(
  key: RiskbirdPagedModuleKey,
  items: unknown[],
): { start: string | null; end: string | null } | null {
  const dates = items
    .flatMap((item) => moduleDates(key, item))
    .map(normalizeRangeDate)
    .filter((value): value is string => Boolean(value))
    .sort();
  if (dates.length === 0) {
    return null;
  }
  return { start: dates[0], end: dates[dates.length - 1] };
}

function moduleHasSkeleton(container: Element): boolean {
  return container.querySelector("table .xs-skeleton") !== null;
}

function findModuleReloadButton(container: Element): HTMLButtonElement | null {
  return (
    Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) =>
        cleanText(button.textContent) === "重新加载" &&
        !button.disabled &&
        button.getAttribute("aria-disabled") !== "true",
    ) ?? null
  );
}

function moduleRestricted(container: Element): boolean {
  return RESTRICTED_PATTERN.test(cleanText(container.textContent));
}

function moduleHasExplicitEmpty(container: Element): boolean {
  const text = cleanText(container.textContent);
  return /(暂无数据|暂无相关信息|暂无内容|暂无$)/.test(text);
}

function moduleSignature(container: Element): string {
  const rows = Array.from(container.querySelectorAll("table tbody tr"));
  return `${rows.length}#${rows
    .map((row) => {
      const links = Array.from(row.querySelectorAll("a[href]"))
        .map((anchor) => anchor.getAttribute("href") ?? "")
        .join(",");
      return `${cleanText(row.textContent)}::${links}`;
    })
    .join("||")}`;
}

function moduleRawRowCount(container: Element): number {
  return Array.from(container.querySelectorAll("table tbody tr")).filter(
    (row) => !row.querySelector(".xs-skeleton") && cleanText(row.textContent).length > 0,
  ).length;
}

function hashText(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function pageWaitTimeout(waitMs: number): number {
  return waitMs > 0 ? Math.max(2500, waitMs * 8) : 0;
}

function findModulePager(container: Element): HTMLElement | null {
  return (
    container.querySelector<HTMLElement>(".xs-pagination-wrap.ent-pagination") ??
    container.querySelector<HTMLElement>(".ent-pagination[current-page]")
  );
}

function getPagerCurrentPage(pager: HTMLElement): string {
  const attribute = pager.getAttribute("current-page");
  if (attribute) {
    return attribute;
  }
  return cleanText(pager.querySelector(".el-pager li.is-active, .el-pager li.active")?.textContent);
}

function getPagerTotalPages(pager: HTMLElement): number {
  const numbers = Array.from(pager.querySelectorAll(".el-pager li.number"))
    .map((button) => Number(cleanText(button.textContent)))
    .filter((value) => Number.isFinite(value) && value > 0);
  return numbers.length > 0 ? Math.max(...numbers) : 1;
}

function pagerButtonDisabled(button: HTMLButtonElement): boolean {
  return button.disabled || button.getAttribute("aria-disabled") === "true" || button.classList.contains("disabled");
}

async function waitForModuleReady(
  document: Document,
  container: Element,
  key: RiskbirdPagedModuleKey,
  expected: number | null,
  timeoutMs: number,
): Promise<"ready" | "empty" | "timeout" | "restricted"> {
  const deadline = Date.now() + timeoutMs;
  let stableSignature: string | null = null;
  let stableSince = 0;
  while (true) {
    if (moduleRestricted(container)) {
      return "restricted";
    }
    if (!moduleHasSkeleton(container)) {
      const items = extractModuleRows(document, container, key);
      if (items.length > 0) {
        if (timeoutMs <= 0) {
          return "ready";
        }
        const signature = moduleSignature(container);
        if (signature === stableSignature && Date.now() - stableSince >= 120) {
          return "ready";
        }
        if (signature !== stableSignature) {
          stableSignature = signature;
          stableSince = Date.now();
        }
      } else {
        stableSignature = null;
        if (moduleHasExplicitEmpty(container)) {
          return "empty";
        }
        if (expected === null && timeoutMs <= 0) {
          return "ready";
        }
      }
    }
    if (timeoutMs <= 0 || Date.now() >= deadline) {
      return "timeout";
    }
    await sleep(60);
  }
}

async function waitForModulePage(
  container: Element,
  pager: HTMLElement,
  expectedPage: string,
  previousSignature: string,
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  let stableSignature: string | null = null;
  let stableSince = 0;
  while (true) {
    const matches =
      getPagerCurrentPage(pager) === expectedPage &&
      !moduleHasSkeleton(container) &&
      moduleRawRowCount(container) > 0 &&
      moduleSignature(container) !== previousSignature;
    if (matches) {
      if (timeoutMs <= 0) {
        return true;
      }
      const signature = moduleSignature(container);
      if (signature === stableSignature && Date.now() - stableSince >= 120) {
        return true;
      }
      if (signature !== stableSignature) {
        stableSignature = signature;
        stableSince = Date.now();
      }
    } else {
      stableSignature = null;
    }
    if (timeoutMs <= 0 || Date.now() >= deadline) {
      return false;
    }
    await sleep(60);
  }
}

async function clickPagerPage(
  container: Element,
  pager: HTMLElement,
  targetPage: string,
  waitMs: number,
): Promise<boolean> {
  if (getPagerCurrentPage(pager) === targetPage) {
    return true;
  }
  const button = Array.from(pager.querySelectorAll<HTMLElement>(".el-pager li.number")).find(
    (item) => cleanText(item.textContent) === targetPage,
  );
  if (!button) {
    return false;
  }
  const previousSignature = moduleSignature(container);
  button.click();
  return waitForModulePage(container, pager, targetPage, previousSignature, pageWaitTimeout(waitMs));
}

async function clickNextPage(
  container: Element,
  pager: HTMLElement,
  currentPage: string,
  waitMs: number,
): Promise<{ ok: boolean; retries: number }> {
  const targetPage = String(Number(currentPage) + 1);
  const timeout = pageWaitTimeout(waitMs);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const nextButton = pager.querySelector<HTMLButtonElement>("button.btn-next");
    if (!nextButton || pagerButtonDisabled(nextButton)) {
      return { ok: false, retries: attempt };
    }
    const previousSignature = moduleSignature(container);
    nextButton.click();
    let ok = await waitForModulePage(container, pager, targetPage, previousSignature, timeout);
    if (ok) {
      return { ok: true, retries: attempt };
    }
    if (getPagerCurrentPage(pager) === targetPage) {
      const targetButton = Array.from(pager.querySelectorAll<HTMLElement>(".el-pager li.number")).find(
        (item) => cleanText(item.textContent) === targetPage,
      );
      if (targetButton) {
        const staleSignature = moduleSignature(container);
        targetButton.click();
        ok = await waitForModulePage(container, pager, targetPage, staleSignature, timeout);
        if (ok) {
          return { ok: true, retries: attempt + 1 };
        }
      }
      return { ok: false, retries: attempt + 1 };
    }
  }
  return { ok: false, retries: 2 };
}

async function restoreModulePage(
  container: Element,
  pager: HTMLElement,
  originalPage: string,
  waitMs: number,
): Promise<void> {
  let guard = 0;
  while (getPagerCurrentPage(pager) !== originalPage && guard < 100) {
    guard += 1;
    const current = Number(getPagerCurrentPage(pager));
    const target = Number(originalPage);
    if (!Number.isFinite(current) || !Number.isFinite(target)) {
      break;
    }
    if (target < current) {
      const previousButton = pager.querySelector<HTMLButtonElement>("button.btn-prev");
      if (!previousButton || pagerButtonDisabled(previousButton)) {
        break;
      }
      const signature = moduleSignature(container);
      previousButton.click();
      if (!(await waitForModulePage(container, pager, String(current - 1), signature, waitMs > 0 ? 1500 : 0))) {
        break;
      }
    } else if (target > current) {
      const signature = moduleSignature(container);
      const nextButton = pager.querySelector<HTMLButtonElement>("button.btn-next");
      if (!nextButton || pagerButtonDisabled(nextButton)) {
        break;
      }
      nextButton.click();
      if (!(await waitForModulePage(container, pager, String(current + 1), signature, waitMs > 0 ? 1500 : 0))) {
        break;
      }
    }
  }
}

async function expandModuleCells(container: Element, waitMs: number): Promise<void> {
  const buttons = Array.from(container.querySelectorAll<HTMLElement>(".td-box-more-btn")).filter((button) =>
    cleanText(button.textContent).includes("展开"),
  );
  if (buttons.length === 0) {
    return;
  }
  for (const button of buttons) {
    button.click();
  }
  await sleep(waitMs);
}

async function collectPagedModule(
  document: Document,
  container: Element,
  key: RiskbirdPagedModuleKey,
  menu: RiskbirdMenuCount | undefined,
  label: string,
  waitMs: number,
  maxPages: number,
  options: RiskbirdPagedCollectOptions = {},
): Promise<{ items: unknown[]; status: ModuleCaptureStatus }> {
  const expected = menu?.expected ?? null;
  const rawUnknown = Boolean(menu?.rawCount && menu.rawCount.endsWith("+"));
  if (expected === 0) {
    return {
      items: [],
      status: {
        state: "empty",
        expected: 0,
        collected: 0,
        pages: 0,
        visitedPages: 0,
        timeRange: null,
        note: `${label}页面明确显示0条`,
      },
    };
  }
  if (waitMs > 0) {
    try {
      (container as HTMLElement).scrollIntoView?.({ block: "center" });
    } catch {
      // ignore environments without layout support
    }
    await sleep(Math.min(waitMs, 120));
  }
  if (moduleRestricted(container)) {
    return {
      items: [],
      status: {
        state: "restricted",
        expected,
        collected: 0,
        pages: null,
        visitedPages: 0,
        timeRange: null,
        retryable: false,
        note: `${label}需权限或登录后查看，免费页面未取得`,
      },
    };
  }

  const readyBudget =
    waitMs > 0 ? options.readyTimeoutMs ?? Math.max(2000, waitMs * 8) : 0;
  const waitBudget = waitMs > 0 ? Math.max(2000, waitMs * 8) : 0;
  let reloadClicked = false;
  let ready: "ready" | "empty" | "timeout" | "restricted" = "timeout";
  if (waitMs > 0 && options.reloadOnSkeleton) {
    const naturalWait = Math.min(readyBudget, options.naturalWaitMs ?? 4000);
    ready = await waitForModuleReady(document, container, key, expected, naturalWait);
    if (ready === "timeout" && readyBudget > naturalWait && moduleHasSkeleton(container)) {
      const reloadButton = findModuleReloadButton(container);
      if (reloadButton) {
        reloadButton.click();
        reloadClicked = true;
      }
      ready = await waitForModuleReady(
        document,
        container,
        key,
        expected,
        readyBudget - naturalWait,
      );
    }
  } else {
    ready = await waitForModuleReady(document, container, key, expected, readyBudget);
  }
  if (ready === "restricted") {
    return {
      items: [],
      status: {
        state: "restricted",
        expected,
        collected: 0,
        pages: null,
        visitedPages: 0,
        timeRange: null,
        retryable: false,
        note: `${label}需权限或登录后查看，免费页面未取得`,
      },
    };
  }
  if (ready === "empty") {
    return {
      items: [],
      status: {
        state: "empty",
        expected: expected ?? 0,
        collected: 0,
        pages: 0,
        visitedPages: 0,
        timeRange: null,
        note: `${label}页面显示暂无数据`,
      },
    };
  }
  if (ready === "timeout") {
    return {
      items: [],
      status: {
        state: "timeout",
        expected,
        collected: 0,
        pages: null,
        visitedPages: 0,
        timeRange: null,
        retryable: true,
        note: `${label}模块仍为骨架屏或未加载完成${rawUnknown ? "（页面显示999+）" : ""}${
          reloadClicked ? "；已点击页面提供的重新加载仍超时" : ""
        }`,
      },
    };
  }

  const pager = findModulePager(container);
  const totalPages = pager ? getPagerTotalPages(pager) : 1;
  const originalPage = pager ? getPagerCurrentPage(pager) || "1" : "1";
  let failure: string | null = null;
  if (pager && originalPage !== "1") {
    const moved = await clickPagerPage(container, pager, "1", waitMs);
    if (!moved) {
      failure = "无法回到第1页，未开始分页采集";
    }
  }

  const pageLimit = Math.min(totalPages, maxPages);
  let items: unknown[] = [];
  let visitedPages = 0;
  let retries = 0;
  const pageStats: NonNullable<ModuleCaptureStatus["pageStats"]> = [];
  if (!failure) {
    for (let page = 1; page <= pageLimit; page += 1) {
      const pageText = String(page);
      if (pager) {
        const readyForPage =
          getPagerCurrentPage(pager) === pageText && !moduleHasSkeleton(container)
            ? true
            : await waitForModulePage(container, pager, pageText, moduleSignature(container), waitMs > 0 ? waitBudget : 0);
        if (!readyForPage) {
          failure = `第${page}页加载超时`;
          break;
        }
      }
      await expandModuleCells(container, waitMs);
      const pageItems = extractModuleRows(document, container, key);
      const rawRows = moduleRawRowCount(container);
      const validRows = pageItems.length;
      const uniquePageItems = dedupeBy(pageItems, (item) => moduleDedupeKey(key, item));
      items = dedupeBy([...items, ...pageItems], (item) => moduleDedupeKey(key, item));
      pageStats.push({
        page,
        rawRows,
        validRows,
        uniqueRecords: uniquePageItems.length,
        collectedUnique: items.length,
        fingerprint: hashText(moduleSignature(container)),
      });
      if (pageItems.length === 0 && pager) {
        failure = `第${page}页未读取到数据`;
        break;
      }
      visitedPages += 1;
      if (page < pageLimit && pager) {
        const nextButton = pager.querySelector<HTMLButtonElement>("button.btn-next");
        if (!nextButton || pagerButtonDisabled(nextButton)) {
          failure = `第${page + 1}页无可用下一页按钮`;
          break;
        }
        const advanced = await clickNextPage(container, pager, pageText, waitMs);
        retries += advanced.retries;
        if (!advanced.ok) {
          failure = `第${page + 1}页加载超时或数据未刷新`;
          break;
        }
      }
    }
  }

  if (pager && getPagerCurrentPage(pager) !== originalPage) {
    await restoreModulePage(container, pager, originalPage, waitMs);
  }

  const timeRange = computeTimeRange(key, items);
  const notes: string[] = [];
  if (rawUnknown) {
    notes.push("页面显示999+，实际总数未知");
  }
  if (totalPages > maxPages) {
    notes.push(`达到分页上限${maxPages}页，剩余${totalPages - maxPages}页未采集`);
  }
  if (failure) {
    notes.push(failure);
  }
  if (expected !== null && items.length < expected) {
    notes.push(`页面显示总数${expected}条，已采${items.length}条`);
  }
  if (retries > 0) {
    notes.push(`分页有限重试${retries}次`);
  }
  if (visitedPages > 0) {
    notes.push(
      `逐页统计：${pageStats
        .map((stat) => `第${stat.page}页原始${stat.rawRows}/有效${stat.validRows}/页内唯一${stat.uniqueRecords}/累计唯一${stat.collectedUnique ?? stat.uniqueRecords}/指纹${stat.fingerprint}`)
        .join("；")}`,
    );
  }

  let state: CaptureState;
  if (items.length === 0) {
    state = failure ? (failure.includes("超时") ? "timeout" : "error") : "unknown";
  } else if (failure) {
    state = "partial";
  } else if (visitedPages < totalPages || totalPages > maxPages) {
    state = "partial";
  } else if (expected !== null && items.length < expected) {
    state = "partial";
  } else {
    state = "loaded";
  }
  if (state === "partial" && !failure && expected === null && visitedPages === totalPages && totalPages <= maxPages) {
    state = "loaded";
  }
  if (expected === null && rawUnknown && visitedPages === totalPages && totalPages <= maxPages) {
    notes.push(`已遍历全部${totalPages}页`);
  }

  return {
    items,
    status: {
      state,
      expected,
      collected: items.length,
      pages: totalPages,
      visitedPages,
      timeRange,
      retryable: state === "partial" || state === "timeout" || state === "error",
      note: notes.length > 0 ? notes.join("；") : undefined,
      retries,
      pageStats: pageStats.length > 0 ? pageStats : undefined,
    },
  };
}

function moduleStatusWithoutContainer(
  label: string,
  menu: RiskbirdMenuCount | undefined,
  pageRendered: boolean,
): ModuleCaptureStatus {
  if (menu?.expected === 0) {
    return {
      state: "empty",
      expected: 0,
      collected: 0,
      pages: 0,
      visitedPages: 0,
      timeRange: null,
      note: `${label}页面明确显示0条`,
    };
  }
  if (!pageRendered) {
    return {
      state: "unvisited",
      expected: menu?.expected ?? null,
      collected: 0,
      pages: null,
      visitedPages: 0,
      timeRange: null,
      retryable: true,
      note: `${label}所在页面尚未渲染或未访问`,
    };
  }
  if (menu && (menu.expected !== null || menu.rawCount)) {
    return {
      state: "unvisited",
      expected: menu.expected,
      collected: 0,
      pages: null,
      visitedPages: 0,
      timeRange: null,
      retryable: true,
      note: `${label}页面显示${menu.rawCount ?? menu.expected ?? "有数据"}条，但当前页签未渲染该模块，尚未取得`,
    };
  }
  if (menu?.disabled) {
    return {
      state: "unknown",
      expected: null,
      collected: 0,
      pages: null,
      visitedPages: 0,
      timeRange: null,
      retryable: true,
      note: `${label}菜单为不可用/未展示状态但未显示明确数字，不能确认是0条或未采集`,
    };
  }
  return {
    state: "unknown",
    expected: menu?.expected ?? null,
    collected: 0,
    pages: null,
    visitedPages: 0,
    timeRange: null,
    retryable: true,
    note: menu
      ? `${label}页面未显示总数且当前未找到模块，不能确认是0条`
      : `${label}未找到模块且页面未展示总数，不能确认是0条`,
  };
}

function buildYearReportStatus(
  links: AnnualReportLink[],
  menu: RiskbirdMenuCount | undefined,
  pageRendered: boolean,
): ModuleCaptureStatus {
  const expected = menu?.expected ?? null;
  const rawUnknown = Boolean(menu?.rawCount && menu.rawCount.endsWith("+"));
  const dates = links
    .map((item) => (item.publishDate ? normalizeRangeDate(item.publishDate) : null))
    .filter((value): value is string => Boolean(value))
    .sort();
  const timeRange = dates.length > 0 ? { start: dates[0], end: dates[dates.length - 1] } : null;
  let state: CaptureState;
  if (menu?.expected === 0) {
    state = links.length === 0 ? "empty" : "partial";
  } else if (expected !== null) {
    state = links.length >= expected ? "loaded" : links.length > 0 ? "partial" : "timeout";
  } else if (links.length > 0) {
    state = "loaded";
  } else if (!pageRendered) {
    state = "timeout";
  } else {
    state = "unknown";
  }
  const notes: string[] = [];
  if (rawUnknown) {
    notes.push("页面显示999+，实际总数未知");
  }
  if (expected !== null && links.length < expected) {
    notes.push(`页面显示总数${expected}条，已采${links.length}条`);
  }
  return {
    state,
    expected,
    collected: links.length,
    pages: null,
    visitedPages: 0,
    timeRange,
    retryable: state === "partial" || state === "timeout" || state === "unknown",
    note: notes.length > 0 ? notes.join("；") : undefined,
  };
}

function shouldWarnForCoverage(status: ModuleCaptureStatus, moduleKey?: string): boolean {
  if (["partial", "timeout", "restricted", "error", "missing"].includes(status.state)) {
    return true;
  }
  if (status.state === "unvisited") {
    return status.expected === null || status.expected > 0;
  }
  if (status.state === "unknown") {
    if (status.expected !== null && status.expected > 0) {
      return true;
    }
    return Boolean(moduleKey && CORE_COVERAGE_MODULES.has(moduleKey));
  }
  return false;
}

function describeCoverageGap(label: string, status: ModuleCaptureStatus): string {
  const counts =
    status.expected !== null
      ? `已采${status.collected}/${status.expected}条`
      : `已采${status.collected}条（页面总数未知）`;
  const pages =
    status.pages !== null && status.pages !== undefined
      ? `，${status.visitedPages ?? 0}/${status.pages}页`
      : "";
  const note = status.note ? `；${status.note}` : "";
  const retry = status.retryable ? "；可重新采集重试" : "";
  return `${label}采集不完整：${counts}${pages}${note}${retry}；未取得部分不等于0条，不能据此排除关联`;
}

function statusOf(count: number, name: string): { state: "loaded" | "empty"; expected: null; collected: number; note?: string } {
  return count > 0
    ? { state: "loaded", expected: null, collected: count }
    : { state: "empty", expected: null, collected: 0, note: `${name}未显示数据（可能为 0 条、需切换标签或当前版本尚未加载）` };
}

function collectTables(root: ParentNode): TableData[] {
  const nested = Array.from(root.querySelectorAll("table"));
  const rootTag = (root as unknown as { tagName?: string }).tagName;
  const tables = rootTag === "TABLE" ? [root as unknown as HTMLTableElement, ...nested] : nested;
  return tables
    .map((table) => {
      const headerCells = Array.from(table.querySelectorAll("thead th, thead td"));
      const headers =
        headerCells.length > 0
          ? headerCells.map(cleanCellText)
          : Array.from(table.querySelectorAll("tbody tr:first-child th, tbody tr:first-child td")).map(cleanCellText);
      const rowElements = Array.from(table.querySelectorAll("tbody tr"));
      const rows = rowElements.map((row) =>
        Array.from(row.querySelectorAll("td, th")).map(cleanCellText),
      );
      const links = rowElements.map((row) =>
        Array.from(row.querySelectorAll("td, th")).map((cell) => {
          const anchor = cell.querySelector<HTMLAnchorElement>("a[href]");
          const raw = anchor?.getAttribute("href")?.trim();
          if (!raw || raw === "#" || /^javascript:/i.test(raw)) {
            return null;
          }
          try {
            const base = table.ownerDocument?.location?.href || "https://www.riskbird.com";
            return new URL(raw, base).href;
          } catch {
            return raw;
          }
        }),
      );
      return { headers, rows, links };
    })
    .filter((table) => table.headers.some(Boolean));
}

function findHeader(headers: string[], patterns: RegExp[]): number {
  return headers.findIndex((header) => patterns.some((pattern) => pattern.test(header)));
}

function cellValue(row: string[], index: number): string | null {
  if (index < 0 || index >= row.length) {
    return null;
  }
  const value = cleanText(row[index]);
  return value && !/^-+$|^—$/.test(value) ? value : null;
}

function parsePercent(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const match = value.replace(/,/g, "").match(/(-?\d+(?:\.\d+)?)\s*%/);
  return match ? Number(match[1]) : null;
}

function extractShareholderDetails(document: Document, tables: TableData[]): ShareholderDetail[] {
  const details: ShareholderDetail[] = [];
  for (const table of tables) {
    const nameIndex = findHeader(table.headers, [/^股东名称$/, /股东名称/]);
    if (nameIndex < 0) {
      continue;
    }
    const ratioIndex = findHeader(table.headers, [/认缴出资比例/, /持股比例/, /出资比例/]);
    const subscribedIndex = findHeader(table.headers, [/认缴出资额/, /持股数量/]);
    const subscribedDateIndex = findHeader(table.headers, [/认缴出资日期/]);
    const paidIndex = findHeader(table.headers, [/实缴出资额/]);
    const paidDateIndex = findHeader(table.headers, [/实缴出资日期/]);
    const benefitIndex = findHeader(table.headers, [/最终受益股份/]);
    if (ratioIndex < 0 && subscribedIndex < 0) {
      continue;
    }
    const tableRows = Array.from(document.querySelectorAll("table")).find(
      (candidate) => Array.from(candidate.querySelectorAll("thead th")).map((cell) => cleanText(cell.textContent)).join("|") === table.headers.join("|"),
    );
    const htmlRows = tableRows ? Array.from(tableRows.querySelectorAll("tbody tr")) : [];
    for (let rowIndex = 0; rowIndex < table.rows.length; rowIndex += 1) {
      const row = table.rows[rowIndex];
      const htmlRow = htmlRows[rowIndex];
      const nameCell = htmlRow?.querySelectorAll("td, th")[nameIndex];
      const name = extractNameFromCell(nameCell) || cellValue(row, nameIndex) || "";
      if (!name || /^合计$|^小计$|^序号$/.test(name)) {
        continue;
      }
      const ratioText = cellValue(row, ratioIndex);
      const entityType = inferEntityType(name, nameCell);
      details.push({
        name,
        entityType,
        ratio: parsePercent(ratioText),
        ratioText,
        subscribedAmount: cellValue(row, subscribedIndex),
        subscribedDate: cellValue(row, subscribedDateIndex),
        paidAmount: cellValue(row, paidIndex),
        paidDate: cellValue(row, paidDateIndex),
        benefitRatio: parsePercent(cellValue(row, benefitIndex)),
        sourceSection: "股东信息",
      });
    }
  }
  return dedupeBy(details, (item) => `${item.name}|${item.ratioText ?? ""}|${item.subscribedAmount ?? ""}`);
}

function extractNameFromCell(cell: Element | null | undefined): string {
  if (!cell) {
    return "";
  }
  const link = cell.querySelector<HTMLAnchorElement>('a[href*="personName="]');
  if (link) {
    try {
      const name = new URL(link.href, "https://www.riskbird.com").searchParams.get("personName") ?? "";
      if (name) {
        return cleanText(name);
      }
    } catch {
      // ignore invalid link
    }
  }
  const text = cleanCellText(cell);
  const compact = text.replace(/\s+/g, "");
  const organization = compact.match(/^.{0,4}?(.+?(?:公司|企业|合伙|事务所|中心|厂|店|合作社|集团|基金|银行|研究院))/);
  return organization ? organization[1] : compact;
}

function inferEntityType(name: string, nameCell?: Element | null): ShareholderEntityType {
  if (nameCell?.querySelector('a[href*="personName="]')) {
    return "natural";
  }
  if (/(公司|企业|合伙|事务所|中心|厂|店|合作社|集团|基金|银行|研究院|协会|社团|单位)/.test(name)) {
    return "legal";
  }
  return /^[\u4e00-\u9fa5·]{2,6}$/.test(name) ? "natural" : "unknown";
}

function extractActualControllers(tables: TableData[]): ActualControllerInfo[] {
  const results: ActualControllerInfo[] = [];
  for (const table of tables) {
    if (table.headers.length < 2) {
      continue;
    }
    const directHeader = table.headers[1];
    const isDirect = ["控股股东", "实际控制人", "最终控制人", "实际控制人名称"].includes(directHeader);
    if (!isDirect) {
      continue;
    }
    const nameIndex = directHeader === "实际控制人名称" ? 1 : findHeader(table.headers, [/名称|控股股东|实际控制人|最终控制人/]);
    const kindIndex = findHeader(table.headers, [/实控人类型|类型/]);
    const benefitIndex = findHeader(table.headers, [/最终受益股份|持股比例/]);
    const votingIndex = findHeader(table.headers, [/表决权比例|总持股比例/]);
    for (const row of table.rows) {
      const name = cellValue(row, nameIndex) || cellValue(row, 1) || "";
      if (!name || /^序号$|^[-—]+$/.test(name)) {
        continue;
      }
      const cleanName = stripPersonDecoration(name);
      if (!cleanName) {
        continue;
      }
      results.push({
        name: cleanName,
        kind: cellValue(row, kindIndex),
        benefitRatio: parsePercent(cellValue(row, benefitIndex)),
        votingRatio: parsePercent(cellValue(row, votingIndex)),
        sourceSection: directHeader,
      });
    }
  }
  return dedupeBy(results, (item) => `${item.sourceSection}|${item.name}`);
}

function extractBeneficialOwners(tables: TableData[]): BeneficialOwnerInfo[] {
  const results: BeneficialOwnerInfo[] = [];
  for (const table of tables) {
    const nameIndex = findHeader(table.headers, [/受益所有人名称/, /受益所有人/]);
    if (nameIndex < 0 || !table.headers.some((header) => header.includes("受益类型"))) {
      continue;
    }
    const typeIndex = findHeader(table.headers, [/受益类型/]);
    const ratioIndex = findHeader(table.headers, [/最终受益股份|受益比例/]);
    const roleIndex = findHeader(table.headers, [/任职类型|职务/]);
    const idIndex = findHeader(table.headers, [/识别方式/]);
    for (const row of table.rows) {
      const name = stripPersonDecoration(cellValue(row, nameIndex) || "");
      if (!name) {
        continue;
      }
      results.push({
        name,
        benefitType: cellValue(row, typeIndex),
        benefitRatio: parsePercent(cellValue(row, ratioIndex)),
        roleType: cellValue(row, roleIndex),
        identification: cellValue(row, idIndex),
        sourceSection: "受益所有人",
      });
    }
  }
  return dedupeBy(results, (item) => item.name);
}

function extractBeneficialShareholders(tables: TableData[]): BeneficialShareholderInfo[] {
  const results: BeneficialShareholderInfo[] = [];
  for (const table of tables) {
    const nameIndex = findHeader(table.headers, [/受益股东名称/]);
    if (nameIndex < 0) {
      continue;
    }
    const typeIndex = findHeader(table.headers, [/受益股东类型|股东类型/]);
    const ratioIndex = findHeader(table.headers, [/最终受益股份/]);
    const chainIndex = findHeader(table.headers, [/股权链/]);
    for (const row of table.rows) {
      const name = stripPersonDecoration(cellValue(row, nameIndex) || "");
      if (!name) {
        continue;
      }
      results.push({
        name,
        shareholderType: cellValue(row, typeIndex),
        benefitRatio: parsePercent(cellValue(row, ratioIndex)),
        chainText: cellValue(row, chainIndex),
        sourceSection: "受益股东",
      });
    }
  }
  return dedupeBy(results, (item) => `${item.name}|${item.benefitRatio ?? ""}`);
}

function extractOutboundInvestments(tables: TableData[]): EquityInvestment[] {
  const results: EquityInvestment[] = [];
  for (const table of tables) {
    const nameIndex = findHeader(table.headers, [/被投资企业/]);
    if (nameIndex < 0) {
      continue;
    }
    const legalIndex = findHeader(table.headers, [/法定代表人/]);
    const capitalIndex = findHeader(table.headers, [/注册资本/]);
    const dateIndex = findHeader(table.headers, [/成立日期/]);
    const regionIndex = findHeader(table.headers, [/地区/]);
    const industryIndex = findHeader(table.headers, [/行业/]);
    const directIndex = findHeader(table.headers, [/直接投资/]);
    const totalIndex = findHeader(table.headers, [/持股合计/]);
    for (const row of table.rows) {
      const name = cellValue(row, nameIndex);
      if (!name) {
        continue;
      }
      const directText = cellValue(row, directIndex);
      const totalText = cellValue(row, totalIndex);
      results.push({
        companyName: name,
        legalRepresentative: cellValue(row, legalIndex),
        registeredCapital: cellValue(row, capitalIndex),
        establishmentDate: cellValue(row, dateIndex),
        region: cellValue(row, regionIndex),
        industry: cellValue(row, industryIndex),
        directRatio: parsePercent(directText),
        totalRatio: parsePercent(totalText),
        ratioText: [directText, totalText].filter(Boolean).join(" / ") || null,
      });
    }
  }
  return dedupeBy(results, (item) => item.companyName);
}

function extractBranches(tables: TableData[]): BranchInfo[] {
  const results: BranchInfo[] = [];
  for (const table of tables) {
    const nameIndex = findHeader(table.headers, [/分支机构名称/]);
    if (nameIndex < 0) {
      continue;
    }
    const managerIndex = findHeader(table.headers, [/负责人/]);
    const dateIndex = findHeader(table.headers, [/成立日期/]);
    const statusIndex = findHeader(table.headers, [/状态/]);
    for (const row of table.rows) {
      const name = cellValue(row, nameIndex);
      if (name) {
        results.push({
          name,
          manager: cellValue(row, managerIndex),
          establishmentDate: cellValue(row, dateIndex),
          status: cellValue(row, statusIndex),
        });
      }
    }
  }
  return dedupeBy(results, (item) => item.name);
}

function extractGroupAffiliations(tables: TableData[]): GroupAffiliation[] {
  const results: GroupAffiliation[] = [];
  for (const table of tables) {
    const nameIndex = findHeader(table.headers, [/集团名称/]);
    if (nameIndex < 0) {
      continue;
    }
    const parentIndex = findHeader(table.headers, [/母公司/]);
    const controllerIndex = findHeader(table.headers, [/实际控制人/]);
    const coreIndex = findHeader(table.headers, [/核心成员/]);
    const peripheryIndex = findHeader(table.headers, [/外围成员/]);
    const memberIndex = findHeader(table.headers, [/集团成员/]);
    for (const row of table.rows) {
      const groupName = cellValue(row, nameIndex);
      if (groupName) {
        results.push({
          groupName,
          parentName: cellValue(row, parentIndex),
          controllerName: cellValue(row, controllerIndex),
          coreMembers: cellValue(row, coreIndex),
          peripheralMembers: cellValue(row, peripheryIndex),
          memberInfo: cellValue(row, memberIndex),
        });
      }
    }
  }
  return dedupeBy(results, (item) => item.groupName);
}

function extractPartners(tables: TableData[]): PartnerInfo[] {
  const results: PartnerInfo[] = [];
  for (const table of tables) {
    const partnerHeaderIndex = findHeader(table.headers, [/合伙人名称|执行事务合伙人|合伙人姓名/]);
    if (partnerHeaderIndex < 0) {
      continue;
    }
    if (table.headers.some((header) => /被投资企业|受益所有人|受益股东|股东名称/.test(header))) {
      continue;
    }
    const roleIndex = findHeader(table.headers, [/合伙类型|合伙人类别|角色|职务|类型/]);
    const ratioIndex = findHeader(table.headers, [/出资比例|持股比例|份额|出资额/]);
    for (const row of table.rows) {
      const name = cellValue(row, partnerHeaderIndex);
      if (!name) {
        continue;
      }
      results.push({
        name,
        role: cellValue(row, roleIndex) ?? table.headers[partnerHeaderIndex],
        ratioText: cellValue(row, ratioIndex),
      });
    }
  }
  return dedupeBy(results, (item) => `${item.name}|${item.role}`);
}

function extractBiddingRecords(tables: TableData[]): BiddingRecord[] {
  const results: BiddingRecord[] = [];
  for (const table of tables) {
    const titleIndex = findHeader(table.headers, [/公告标题/]);
    const roleIndex = findHeader(table.headers, [/企业角色/]);
    if (titleIndex < 0 || roleIndex < 0) {
      continue;
    }
    const tendererIndex = findHeader(table.headers, [/招标方|采购人/]);
    const typeIndex = findHeader(table.headers, [/公告类型/]);
    const regionIndex = findHeader(table.headers, [/地区/]);
    const dateIndex = findHeader(table.headers, [/公告日期|发布日期/]);
    const contentIndex = findHeader(table.headers, [/^内容$/]);
    for (let rowIndex = 0; rowIndex < table.rows.length; rowIndex += 1) {
      const row = table.rows[rowIndex];
      const title = cellValue(row, titleIndex);
      if (title) {
        const rowLinks = table.links?.[rowIndex] ?? [];
        const candidateDetailUrl = contentIndex >= 0 ? rowLinks[contentIndex] : null;
        const detailUrl = isRiskbirdBiddingDetailUrl(candidateDetailUrl) ? candidateDetailUrl : null;
        const announcementId = extractAnnouncementIdFromUrl(detailUrl);
        const role = cellValue(row, roleIndex);
        const tenderer = cellValue(row, tendererIndex);
        const announceType = cellValue(row, typeIndex);
        const region = cellValue(row, regionIndex);
        const date = cellValue(row, dateIndex);
        const content = cellValue(row, contentIndex);
        results.push({
          title,
          role,
          tenderer,
          announceType,
          region,
          date,
          content,
          announcementId,
          detailUrl,
          rawText: [title, role ?? "-", tenderer ?? "-", announceType ?? "-", region ?? "-", date ?? "-", content ?? "-"].join(" | "),
        });
      }
    }
  }
  return dedupeBy(
    results,
    (item) =>
      `${item.announcementId ?? item.detailUrl ?? ""}|${item.title}|${item.tenderer ?? ""}|${item.date ?? ""}`,
  );
}

function extractAnnouncementIdFromUrl(url: string | null | undefined): string | null {
  if (!url) {
    return null;
  }
  try {
    const parsed = new URL(url);
    if (!/(^|\.)riskbird\.com$/i.test(parsed.hostname) || !/^\/detail\/bidding\/?$/.test(parsed.pathname)) {
      return null;
    }
    const value = parsed.searchParams.get("id")?.trim();
    if (!value || !/^[A-Za-z0-9_-]{4,}$/.test(value)) {
      return null;
    }
    return `bidding:${value}`;
  } catch {
    return null;
  }
}

function isRiskbirdBiddingDetailUrl(url: string | null | undefined): url is string {
  return Boolean(extractAnnouncementIdFromUrl(url));
}

function extractAdministrativeLicenses(tables: TableData[]): AdministrativeLicense[] {
  const results: AdministrativeLicense[] = [];
  for (const table of tables) {
    if (table.headers.some((header) => /发证机构|证书状态|认证项目/.test(header))) {
      continue;
    }
    const certIndex = findHeader(table.headers, [/许可文件编号|证书编号|许可证编号/]);
    const nameIndex = findHeader(table.headers, [/许可文件名称|证书名称/]);
    if (certIndex < 0 || nameIndex < 0) {
      continue;
    }
    const contentIndex = findHeader(table.headers, [/许可内容/]);
    const authorityIndex = findHeader(table.headers, [/许可机关|发证机关/]);
    const fromIndex = findHeader(table.headers, [/有效期自/]);
    const toIndex = findHeader(table.headers, [/有效期至/]);
    for (const row of table.rows) {
      const certificateNo = cellValue(row, certIndex);
      if (certificateNo) {
        results.push({
          certificateNo,
          name: cellValue(row, nameIndex),
          content: cellValue(row, contentIndex),
          authority: cellValue(row, authorityIndex),
          validFrom: cellValue(row, fromIndex),
          validTo: cellValue(row, toIndex),
        });
      }
    }
  }
  return dedupeBy(results, (item) => `${item.certificateNo}|${item.name ?? ""}`);
}

function extractCustomers(tables: TableData[]): CustomerRecord[] {
  const results: CustomerRecord[] = [];
  for (const table of tables) {
    const nameIndex = findHeader(table.headers, [/客户名称/]);
    const countIndex = findHeader(table.headers, [/合作次数/]);
    if (nameIndex < 0 || countIndex < 0) {
      continue;
    }
    const statusIndex = findHeader(table.headers, [/经营状态/]);
    const amountIndex = findHeader(table.headers, [/合作金额/]);
    const dateIndex = findHeader(table.headers, [/合作日期/]);
    const sourceIndex = findHeader(table.headers, [/数据来源/]);
    for (const row of table.rows) {
      const customerName = cellValue(row, nameIndex);
      if (customerName) {
        const countText = cellValue(row, countIndex);
        results.push({
          customerName,
          status: cellValue(row, statusIndex),
          cooperationCount: countText && /^\d+$/.test(countText) ? Number(countText) : null,
          amount: cellValue(row, amountIndex),
          date: cellValue(row, dateIndex),
          source: cellValue(row, sourceIndex),
        });
      }
    }
  }
  return dedupeBy(results, (item) => `${item.customerName}|${item.date ?? ""}`);
}

function extractRecruitmentRecords(tables: TableData[]): RecruitmentRecord[] {
  const results: RecruitmentRecord[] = [];
  for (const table of tables) {
    const positionIndex = findHeader(table.headers, [/招聘职位/]);
    if (positionIndex < 0) {
      continue;
    }
    const dateIndex = findHeader(table.headers, [/发布日期/]);
    const salaryIndex = findHeader(table.headers, [/薪资/]);
    const experienceIndex = findHeader(table.headers, [/职位经验|经验要求/]);
    const locationIndex = findHeader(table.headers, [/办公地点|工作地点|办公地址/]);
    const contentIndex = findHeader(table.headers, [/^内容$/]);
    for (const row of table.rows) {
      const position = cellValue(row, positionIndex);
      if (!position) {
        continue;
      }
      const publishDate = cellValue(row, dateIndex);
      const salary = cellValue(row, salaryIndex);
      const experience = cellValue(row, experienceIndex);
      const location = cellValue(row, locationIndex);
      const content = cellValue(row, contentIndex);
      results.push({
        position,
        publishDate,
        salary,
        experience,
        location,
        content,
        rawText: [position, publishDate ?? "-", salary ?? "-", experience ?? "-", location ?? "-", content ?? "-"].join(" | "),
      });
    }
  }
  return dedupeBy(results, (item) => `${item.position}|${item.publishDate ?? ""}|${item.location ?? ""}|${item.salary ?? ""}`);
}

function extractQualificationCertificates(tables: TableData[]): QualificationCertificate[] {
  const results: QualificationCertificate[] = [];
  for (const table of tables) {
    const certIndex = findHeader(table.headers, [/证书编号|证书号/]);
    const nameIndex = findHeader(table.headers, [/证书名称|认证项目/]);
    if (certIndex < 0 && nameIndex < 0) {
      continue;
    }
    const typeIndex = findHeader(table.headers, [/认证项目|证书类型/]);
    const authorityIndex = findHeader(table.headers, [/发证机构/]);
    const statusIndex = findHeader(table.headers, [/证书状态/]);
    const issueIndex = findHeader(table.headers, [/发证日期/]);
    const validIndex = findHeader(table.headers, [/有效期至/]);
    const contentIndex = findHeader(table.headers, [/^内容$/]);
    for (const row of table.rows) {
      const certificateNo = cellValue(row, certIndex) ?? "";
      const name = cellValue(row, nameIndex);
      if (!certificateNo && !name) {
        continue;
      }
      const certificationType = cellValue(row, typeIndex);
      const authority = cellValue(row, authorityIndex);
      const status = cellValue(row, statusIndex);
      const issueDate = cellValue(row, issueIndex);
      const validTo = cellValue(row, validIndex);
      const content = cellValue(row, contentIndex);
      results.push({
        certificateNo,
        name,
        certificationType,
        authority,
        status,
        issueDate,
        validTo,
        content,
        rawText: [certificateNo || "-", name ?? "-", certificationType ?? "-", authority ?? "-", status ?? "-", issueDate ?? "-", validTo ?? "-", content ?? "-"].join(" | "),
      });
    }
  }
  return dedupeBy(results, (item) => `${item.certificateNo}|${item.name ?? ""}`);
}

function extractExecutivesFromTables(tables: TableData[]): Array<{ name: string; role: string | null }> {
  const results: Array<{ name: string; role: string | null }> = [];
  for (const table of tables) {
    const nameIndex = findHeader(table.headers, [/人员姓名/, /高管姓名/]);
    const roleIndex = findHeader(table.headers, [/^职位$/]);
    if (nameIndex < 0 || roleIndex < 0) {
      continue;
    }
    for (const row of table.rows) {
      const name = stripPersonDecoration(cellValue(row, nameIndex) || "");
      if (!name || /^姓名$/.test(name)) {
        continue;
      }
      results.push({ name, role: cellValue(row, roleIndex) });
    }
  }
  return dedupeBy(results, (item) => `${item.name}|${item.role ?? ""}`);
}

function extractAnnualReportLinks(document: Document): AnnualReportLink[] {
  const links: AnnualReportLink[] = [];
  for (const anchor of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/detail/annualReport/"]'))) {
    const href = anchor.getAttribute("href") ?? "";
    let absolute = href;
    try {
      absolute = new URL(href, document.location?.href || "https://www.riskbird.com").href;
    } catch {
      // keep raw href
    }
    const text = cleanText(anchor.textContent);
    const yearMatch = text.match(/(20\d{2})\s*年度报告/) ?? href.match(/[?&]arCheYear=(20\d{2})/);
    const dateMatch = text.match(/20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}/);
    links.push({
      year: yearMatch ? Number(yearMatch[1]) : null,
      publishDate: dateMatch ? dateMatch[0] : null,
      url: absolute,
    });
  }
  return dedupeBy(links, (item) => item.url);
}

function buildAddressRecords(
  currentAddress: string | null,
  changes: Array<{ date: string; item: string; before: string; after: string }>,
  communicationAddress: string,
  businessAddress: string,
): AddressRecord[] {
  const records: AddressRecord[] = [];
  if (currentAddress) {
    records.push({ address: currentAddress, kind: "registered", date: null, sourceSection: "工商信息-注册地址" });
  }
  if (communicationAddress) {
    records.push({ address: communicationAddress, kind: "communication", date: null, sourceSection: "工商信息-通信地址" });
  }
  if (businessAddress) {
    records.push({ address: businessAddress, kind: "business", date: null, sourceSection: "工商信息-经营场所" });
  }
  for (const change of changes) {
    if (!/住所|地址|经营场所/.test(change.item)) {
      continue;
    }
    const appendHistorical = (rawAddress: string, side: "变更前" | "变更后"): void => {
      const candidateStatus = classifyAddressCandidate(rawAddress);
      if (candidateStatus === "non_address") {
        return;
      }
      records.push({
        address: rawAddress,
        kind: "historical",
        date: change.date,
        sourceSection: `变更信息-${change.item}-${side}`,
        verificationStatus: candidateStatus === "address" ? "verified" : "uncertain",
      });
    };
    if (change.before) {
      appendHistorical(change.before, "变更前");
    }
    if (change.after) {
      appendHistorical(change.after, "变更后");
    }
  }
  return dedupeBy(records, (item) => `${item.address}|${item.kind}|${item.date ?? ""}`);
}

function extractValueByLabel(document: Document, labels: string[]): string {
  const cells = Array.from(document.querySelectorAll("th, td, dt, .label"));
  for (const cell of cells) {
    const text = cleanText(cell.textContent);
    if (!labels.some((label) => text === label || text === `${label}：`)) {
      continue;
    }
    const next = cell.nextElementSibling;
    if (!next) {
      continue;
    }
    const value = cleanFieldValue(next.textContent);
    if (value) {
      return value;
    }
  }
  return "";
}

function stripPersonDecoration(value: string): string {
  const compact = value
    .replace(/\s+/g, "")
    .replace(/(?:作为\d+家.*|关联\d+家企业.*|关联\d+家.*|\d+家.*)$/g, "")
    .replace(/(?:点击复制|点击|复制|>+)$/g, "")
    .trim();
  if (/(公司|企业|合伙|中心|基金|集团|事务所|银行|研究院|合作社)$/.test(compact)) {
    return compact;
  }
  let person = compact;
  if (/^([\u4e00-\u9fa5])\1/.test(person)) {
    person = person.slice(1);
  }
  return person;
}

function cleanFieldValue(value: string | null | undefined): string {
  return cleanText(value)
    .replace(/点击复制|点击|复制/g, "")
    .replace(/更多\s*\d*/g, "")
    .trim();
}

function cleanCellText(cell: Element): string {
  const clone = cell.cloneNode(true) as Element;
  for (const logo of Array.from(clone.querySelectorAll(".xs-ent-logo-box, .xs-ent-logo-text"))) {
    logo.remove();
  }
  return cleanText(clone.textContent);
}

function cleanText(value: string | null | undefined): string {
  return value?.normalize("NFKC").replace(/\s+/g, " ").trim() ?? "";
}

function dedupeBy<T>(items: T[], keyFn: (item: T) => string): T[] {
  const seen = new Set<string>();
  const results: T[] = [];
  for (const item of items) {
    const key = keyFn(item);
    if (key && !seen.has(key)) {
      seen.add(key);
      results.push(item);
    }
  }
  return results;
}
