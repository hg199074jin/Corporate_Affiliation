import { riskbirdLabelKeywords, riskbirdSelectors } from "./riskbirdSelectors";
import { makeCompanyShortName, normalizePhoneList } from "../shared/normalize";
import type { CompanyCapture, StatusAttention } from "../shared/types";

const REQUIRED_FIELDS: Array<keyof Pick<
  CompanyCapture,
  "companyName" | "status" | "legalRepresentative" | "address" | "phones" | "email" | "executives"
>> = ["companyName", "status", "legalRepresentative", "address", "phones", "email", "executives"];
const PHONE_MATCH_PATTERN = /(?:\+?86\s*)?(?:1(?:3\d|4[5-9]|5\d|6\d|7\d|8\d|9\d)\d{8}|0\d{2,4}[-\s]\d[\d\-*]{5,})/g;
const PHONE_DETECTION_PATTERN = /(?:\+?86\s*)?(?:1(?:3\d|4[5-9]|5\d|6\d|7\d|8\d|9\d)\d{8}|0\d{2,4}[-\s]\d[\d\-*]{5,})/;
const EMAIL_MATCH_PATTERN =
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+?\.(?:com\.cn|com|cn|net|org|edu|gov)(?=$|[^A-Z0-9._%+-]|[A-Z0-9._%+-]+@)/gi;
const EMAIL_DETECTION_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+?\.(?:com\.cn|com|cn|net|org|edu|gov)/i;
const DYNAMIC_SECTION_SETTLE_TIMEOUT_MS = 5000;
const DYNAMIC_SECTION_POLL_MS = 250;

export function extractRiskbirdCompany(document: Document, capturedAt = Date.now()): CompanyCapture {
  const sourceUrl = document.location.href;
  const pageText = getPageText(document);
  const companyName = getFirstText(document, riskbirdSelectors.companyName) || extractCompanyNameFromText(pageText);
  const structuredStatus = normalizeStatusText(extractByLabels(document, riskbirdLabelKeywords.status));
  const status = structuredStatus || normalizeStatusText(extractTextValue(pageText, riskbirdLabelKeywords.status));
  const legalRepresentative =
    normalizePersonText(extractByLabels(document, riskbirdLabelKeywords.legalRepresentative)) ||
    normalizePersonText(extractTextValue(pageText, riskbirdLabelKeywords.legalRepresentative));
  const address = extractByLabels(document, riskbirdLabelKeywords.address) || extractTextValue(pageText, riskbirdLabelKeywords.address);
  const emails = extractEmails(document, pageText);
  const email = emails[0] ?? null;
  const phoneResult = extractPhones(document);
  const shareholders = extractShareholders(document);
  const executives = extractExecutives(document);
  const statusAttention = parseStatusAttention(status, pageText);

  const capture: CompanyCapture = {
    id: makeCaptureId(sourceUrl, companyName),
    companyName,
    shortName: makeCompanyShortName(companyName),
    status: status || null,
    abnormalDate: statusAttention?.kind === "abnormal" ? statusAttention.date : null,
    statusAttention,
    legalRepresentative: legalRepresentative || null,
    address: address || null,
    phones: phoneResult.phones,
    email,
    emails,
    shareholders,
    executives,
    sourceUrl,
    capturedAt,
    missingFields: [],
    warnings: phoneResult.warnings,
  };

  capture.missingFields = REQUIRED_FIELDS.filter((field) => {
    const value = capture[field];
    return Array.isArray(value) ? value.length === 0 : !value;
  });

  return capture;
}

export async function prepareRiskbirdDynamicSections(
  document: Document,
  waitMs = 120,
  settleTimeoutMs = DYNAMIC_SECTION_SETTLE_TIMEOUT_MS,
): Promise<void> {
  const view = document.defaultView;
  if (!view) {
    return;
  }

  const originalX = view.scrollX;
  const originalY = view.scrollY;
  const targets = findDynamicSectionTargets(document);

  for (const target of targets) {
    target.scrollIntoView({ block: "center" });
    await wait(waitMs);
  }

  const scrollHeight = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
  const maxScrollTop = Math.max(0, scrollHeight - view.innerHeight);
  for (const ratio of [0.35, 0.6, 0.85, 1]) {
    view.scrollTo(0, Math.round(maxScrollTop * ratio));
    await wait(waitMs);
  }

  await waitForDynamicSectionData(document, targets.length > 0 ? settleTimeoutMs : 0);
  view.scrollTo(originalX, originalY);
}

export async function expandRiskbirdPhoneMenus(document: Document, waitMs = 120): Promise<void> {
  const popoversBeforeClick = new Map(
    getPhonePopoverElements(document).map((element) => [
      element,
      {
        text: cleanText(element.textContent),
        visible: isElementVisible(element),
      },
    ]),
  );
  const candidates = Array.from(document.querySelectorAll<HTMLElement>("button, a, span, div")).filter((element) => {
    const text = cleanText(element.textContent);
    return /^更多\s*\d*$/.test(text) || text.includes("更多");
  });

  for (const candidate of candidates) {
    const contextText = cleanText(candidate.closest(".field-row, li, tr, div")?.textContent);
    if (!isEnterprisePhoneMoreContext(contextText)) {
      continue;
    }

    triggerPopover(candidate);
  }

  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }

  for (const popover of getPhonePopoverElements(document)) {
    const text = cleanText(popover.textContent);
    const before = popoversBeforeClick.get(popover);
    const isNewPopover = !before;
    const becameVisible = Boolean(before && !before.visible && isElementVisible(popover));
    const textChanged = Boolean(before && before.text !== text);

    if (isNewPopover || becameVisible || textChanged) {
      if (containsPhoneNumber(text)) {
        popover.setAttribute("data-riskbird-expanded-phone-popover", "true");
      }
      if (containsEmail(text)) {
        popover.setAttribute("data-riskbird-expanded-email-popover", "true");
      }
    }
  }
}

function findDynamicSectionTargets(document: Document): Element[] {
  const selectors = [
    "#companyShareholder",
    "#companyExecutive",
    "#companyPartner",
    "#companyStockholder",
    "#companyInvestor",
    '[id*="Shareholder"]',
    '[id*="Executive"]',
  ];
  const directTargets = selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)));
  const titledTargets = Array.from(document.querySelectorAll(".xs-data-module-header-title, h2, h3")).filter((element) =>
    /股东|高级职员|主要人员/.test(cleanText(element.textContent)),
  );

  return Array.from(new Set([...directTargets, ...titledTargets]));
}

async function wait(waitMs: number): Promise<void> {
  if (waitMs <= 0) {
    return;
  }

  await new Promise((resolve) => setTimeout(resolve, waitMs));
}

async function waitForDynamicSectionData(document: Document, timeoutMs: number): Promise<void> {
  if (timeoutMs <= 0 || hasDynamicSectionData(document)) {
    return;
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await wait(DYNAMIC_SECTION_POLL_MS);
    if (hasDynamicSectionData(document)) {
      return;
    }
  }
}

function hasDynamicSectionData(document: Document): boolean {
  return extractShareholders(document).length > 0 || extractExecutives(document).length > 0;
}

function triggerPopover(element: HTMLElement): void {
  const view = element.ownerDocument.defaultView;
  const eventInit = { bubbles: true, cancelable: true, view };
  const mouseEvents = ["mouseenter", "mouseover", "pointerenter", "pointerover", "click"] as const;

  for (const eventName of mouseEvents) {
    const EventCtor = eventName.startsWith("pointer") && view?.PointerEvent ? view.PointerEvent : view?.MouseEvent;
    if (EventCtor) {
      element.dispatchEvent(new EventCtor(eventName, eventInit));
    }
  }
}

function getFirstText(document: Document, selectors: readonly string[]): string {
  for (const selector of selectors) {
    const text = cleanText(document.querySelector(selector)?.textContent);
    if (text) {
      return text;
    }
  }

  return "";
}

function extractByLabels(document: Document, labels: readonly string[]): string {
  const rows = Array.from(document.querySelectorAll(".field-row, li, tr, div"));

  for (const row of rows) {
    const rowText = cleanText(row.textContent);
    if (rowText.length > 260) {
      continue;
    }

    const labelElement = Array.from(row.querySelectorAll(".label, th, dt, span")).find((element) =>
      labels.some((label) => cleanText(element.textContent).includes(label)),
    );
    if (!labelElement) {
      continue;
    }

    const valueElement = row.querySelector(".value, td:nth-child(2), dd, a");
    const personName = isPersonLabel(labels) ? extractPersonNameFromElement(row) : "";
    if (personName) {
      return personName;
    }

    const valueText = cleanText(valueElement?.textContent);
    if (valueText && !labels.some((label) => valueText === label)) {
      return cleanupFieldValue(valueText, labels);
    }

    for (const label of labels) {
      if (rowText.includes(label)) {
        return cleanupFieldValue(cleanText(rowText.replace(label, "")), labels);
      }
    }
  }

  return "";
}

function extractEmails(document: Document, pageText: string): string[] {
  const structuredEmail = extractByLabels(document, riskbirdLabelKeywords.email);
  const fieldEmails = extractEmailsFromText(structuredEmail || extractTextValue(pageText, riskbirdLabelKeywords.email));
  const popoverEmails = extractEmailPopoverTexts(document).flatMap(extractEmailsFromText);
  return uniqueTexts([...fieldEmails, ...popoverEmails]);
}

function extractPhones(document: Document): { phones: string[]; warnings: string[] } {
  const phoneContainer =
    document.querySelector(riskbirdSelectors.phones.join(",")) ??
    findRowByLabels(document, riskbirdLabelKeywords.phones);
  const text = cleanText(phoneContainer?.textContent);
  const phoneText = !text || text.length > 260 ? extractTextValue(getPageText(document), riskbirdLabelKeywords.phones) : text;
  const expandedPhones = Array.from(phoneContainer?.querySelectorAll("[data-phone]") ?? [])
    .map((element) => element.getAttribute("data-phone"))
    .filter((value): value is string => Boolean(value));
  const popoverPhones = extractPhonePopoverTexts(document).flatMap(
    (popoverText) => popoverText.match(PHONE_MATCH_PATTERN) ?? [],
  );
  const visiblePhones = phoneText.match(PHONE_MATCH_PATTERN) ?? [];
  const allPhones = [...visiblePhones, ...expandedPhones, ...popoverPhones].filter(isValidExtractedPhone);
  const phones = normalizePhoneList(allPhones);
  const originalPhones = allPhones
    .map((phone) => cleanText(phone))
    .filter((phone, index, array) => phone && array.indexOf(phone) === index);
  const warnings: string[] = [];

  if (phoneText.includes("更多") && expandedPhones.length === 0 && popoverPhones.length === 0) {
    warnings.push("电话更多未展开");
  }

  return {
    phones: originalPhones.length > 0 ? originalPhones : phones,
    warnings,
  };
}

function extractPhonePopoverTexts(document: Document): string[] {
  return Array.from(document.querySelectorAll('[data-riskbird-expanded-phone-popover="true"]'))
    .map((element) => cleanText(element.textContent))
    .filter((text) => Boolean(text));
}

function extractEmailPopoverTexts(document: Document): string[] {
  return Array.from(document.querySelectorAll('[data-riskbird-expanded-email-popover="true"]'))
    .map((element) => cleanText(element.textContent))
    .filter((text) => Boolean(text));
}

function getPhonePopoverElements(document: Document): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      [
        '[role="tooltip"]',
        '[class*="popover"]',
        '[class*="Popover"]',
        '[class*="Popper"]',
        '[class*="tooltip"]',
        '[class*="Tooltip"]',
        '[class*="dropdown"]',
        '[class*="Dropdown"]',
      ].join(","),
    ),
  );
}

function isEnterprisePhoneMoreContext(text: string): boolean {
  const hasPhone = containsPhoneNumber(text);
  const hasEmail = containsEmail(text);
  if (!hasPhone && !hasEmail) {
    return false;
  }

  if (/(会员|客服|查询导出记录|在线反馈|联系?客服|工作时间|ICP备|公网安备)/.test(text)) {
    return false;
  }

  return text.includes("电话") || text.includes("邮箱") || text.includes("更多");
}

function containsPhoneNumber(text: string): boolean {
  return PHONE_DETECTION_PATTERN.test(text);
}

function containsEmail(text: string): boolean {
  return EMAIL_DETECTION_PATTERN.test(text);
}

function isValidExtractedPhone(phone: string): boolean {
  const text = cleanText(phone).replace(/^\+?86\s*/, "");
  const digits = text.replace(/\D/g, "");

  if (/^1(?:3\d|4[5-9]|5\d|6\d|7\d|8\d|9\d)\d{8}$/.test(digits)) {
    return true;
  }

  if (/^0\d{9,11}$/.test(digits) && /[-\s]/.test(text)) {
    return true;
  }

  return false;
}

function isElementVisible(element: HTMLElement): boolean {
  if (element.hidden || element.getAttribute("aria-hidden") === "true") {
    return false;
  }

  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return style?.display !== "none" && style?.visibility !== "hidden" && style?.opacity !== "0";
}

function extractExecutives(document: Document): Array<{ name: string; role: string | null }> {
  const rows = Array.from(document.querySelectorAll(riskbirdSelectors.executives.join(",")));
  const selectedExecutives = rows
    .map((row) => {
      const cells = Array.from(row.querySelectorAll("td, th")).map((cell) => cleanText(cell.textContent));
      return {
        name: cells[0] ?? "",
        role: cells[1] || null,
      };
    })
    .filter((person) => person.name && person.name !== "姓名");

  return uniqueExecutives([...selectedExecutives, ...extractExecutivesFromTables(document)]);
}

function extractExecutivesFromTables(document: Document): Array<{ name: string; role: string | null }> {
  const executives: Array<{ name: string; role: string | null }> = [];
  for (const table of document.querySelectorAll("table")) {
    const headers = getTableHeaders(table);
    const nameColumn = headers.findIndex((header) => header.includes("人员姓名"));
    const roleColumn = headers.findIndex((header) => header.includes("职位"));
    if (nameColumn < 0 || roleColumn < 0) {
      continue;
    }

    for (const row of table.querySelectorAll("tbody tr")) {
      const cells = Array.from(row.querySelectorAll("td, th"));
      const nameCell = cells[nameColumn];
      const name = extractPersonNameFromElement(nameCell) || normalizePersonText(cleanText(nameCell?.textContent));
      const role = cleanupFieldValue(cleanText(cells[roleColumn]?.textContent), []);
      if (name) {
        executives.push({ name, role: role || null });
      }
    }
  }

  return executives;
}

function extractShareholders(document: Document): string[] {
  const names: string[] = [];
  for (const table of document.querySelectorAll("table")) {
    const headers = getTableHeaders(table);
    const shareholderColumn = headers.findIndex((header) => header.includes("股东名称"));
    if (shareholderColumn < 0 || !headers.some((header) => /出资比例|认缴出资/.test(header))) {
      continue;
    }

    for (const row of table.querySelectorAll("tbody tr")) {
      const cells = Array.from(row.querySelectorAll("td, th"));
      const shareholderCell = cells[shareholderColumn];
      const name = extractPersonNameFromElement(shareholderCell) || normalizePersonText(cleanText(shareholderCell?.textContent));
      if (name) {
        names.push(name);
      }
    }
  }

  return uniqueTexts(names);
}

function getTableHeaders(table: Element): string[] {
  return Array.from(table.querySelectorAll("thead th, thead td, tr:first-child th, tr:first-child td")).map((cell) =>
    cleanText(cell.textContent),
  );
}

function findRowByLabels(document: Document, labels: readonly string[]): Element | null {
  return (
    Array.from(document.querySelectorAll(".field-row, li, tr, div")).find((element) => {
      const text = cleanText(element.textContent);
      return text.length <= 260 && labels.some((label) => text.includes(label));
    }) ?? null
  );
}

const FIELD_BOUNDARIES = [
  "复制点击复制",
  "复制",
  "统一社会信用代码",
  "企业名称",
  "法定代表人",
  "负责人",
  "经营状态",
  "登记状态",
  "企业状态",
  "成立日期",
  "注册资本",
  "实缴资本",
  "参保人数",
  "组织机构代码",
  "工商注册号",
  "纳税人识别号",
  "企业类型",
  "营业期限",
  "核准日期",
  "所属地区",
  "所属行业",
  "登记机关",
  "英文名",
  "注册地址",
  "通信地址",
  "经营业务范围",
  "电话",
  "联系电话",
  "邮箱",
  "电子邮箱",
  "官网",
  "地址",
  "自身风险",
  "关注",
  "工商信息",
] as const;

function getPageText(document: Document): string {
  return cleanText(document.body?.textContent ?? document.documentElement.textContent);
}

function extractCompanyNameFromText(text: string): string {
  const labeled = extractTextValue(text, ["企业名称"]);
  if (labeled) {
    return labeled;
  }

  return cleanText(text.match(/[\u4e00-\u9fa5（）、·A-Za-z0-9]+(?:有限责任公司|股份有限公司|有限公司|公司)/)?.[0]);
}

function extractTextValue(text: string, labels: readonly string[]): string {
  for (const label of labels) {
    const index = text.indexOf(label);
    if (index < 0) {
      continue;
    }

    const rawValue = text.slice(index + label.length);
    const withoutPrefix = rawValue.replace(/^[\s:：]+/, "");
    const boundary = FIELD_BOUNDARIES.filter((item) => item !== label)
      .map((item) => withoutPrefix.indexOf(item))
      .filter((position) => position >= 0)
      .sort((left, right) => left - right)[0];
    const value = boundary === undefined ? withoutPrefix : withoutPrefix.slice(0, boundary);
    const cleaned = cleanupFieldValue(value, labels);
    if (cleaned) {
      return cleaned;
    }
  }

  return "";
}

function cleanupFieldValue(value: string, labels: readonly string[]): string {
  let cleaned = cleanText(value)
    .replace(/^[:：]/, "")
    .replace(/更多\s*\d*/g, "")
    .replace(/\d+\s*家\s*>?/g, "")
    .replace(/关联\d+家企业>?/g, "")
    .replace(/家*直接关联企业>?/g, "")
    .replace(/家*关联企业>?/g, "")
    .replace(/点击复制/g, "")
    .replace(/复制/g, "")
    .trim();

  if (labels.includes("邮箱") || labels.includes("电子邮箱")) {
    cleaned = extractEmailFromText(cleaned) || cleaned;
  }

  if (isPersonLabel(labels)) {
    cleaned = normalizePersonText(cleaned);
  }

  return cleaned;
}

function normalizeStatusText(value: string): string {
  const cleaned = cleanupFieldValue(value, riskbirdLabelKeywords.status);
  return /(在营|存续|正常|开业|迁出|注销|吊销|撤销|经营异常|停业|清算)/.test(cleaned) ? cleaned : "";
}

function extractEmailFromText(text: string): string {
  return extractEmailsFromText(text)[0] ?? "";
}

function extractEmailsFromText(text: string): string[] {
  return uniqueTexts(cleanText(text).match(EMAIL_MATCH_PATTERN) ?? []);
}

function normalizePersonText(value: string): string {
  const cleaned = cleanText(value)
    .replace(/\d+\s*家\s*>?/g, "")
    .replace(/关联\d+家企业>?/g, "")
    .replace(/家*直接关联企业>?/g, "")
    .replace(/家*关联企业>?/g, "")
    .replace(/[^\u4e00-\u9fa5·]/g, "")
    .trim();

  return cleaned.replace(/^([\u4e00-\u9fa5])\1(?=[\u4e00-\u9fa5·]{1,4}$)/, "$1").replace(/家$/, "");
}

function parseStatusAttention(status: string, pageText = ""): StatusAttention | null {
  if (!status) {
    return null;
  }

  const statusKindMap: Array<[StatusAttention["kind"], string]> = [
    ["cancellation", "注销"],
    ["revocation", "吊销"],
    ["other", "撤销"],
    ["abnormal", "经营异常"],
    ["moveOut", "迁出"],
  ];
  const matched = statusKindMap.find(([, label]) => status.includes(label));
  if (!matched) {
    return null;
  }

  return {
    kind: matched[0],
    date: extractStatusDate(status) || extractStatusAttentionDate(matched[1], pageText),
    label: matched[1],
    rawText: status,
  };
}

function extractStatusAttentionDate(label: string, pageText: string): string | null {
  const text = cleanText(pageText);
  const labelDatePatterns = [
    new RegExp(`已于\\s*(\\d{4}[-./年]\\d{1,2}[-./月]\\d{1,2})\\s*${label}`),
    new RegExp(`${label}[^\\d]{0,20}(\\d{4}[-./年]\\d{1,2}[-./月]\\d{1,2})`),
  ];

  for (const pattern of labelDatePatterns) {
    const raw = text.match(pattern)?.[1];
    if (raw) {
      return normalizeDateText(raw);
    }
  }

  return null;
}

function extractStatusDate(status: string): string | null {
  const raw = status.match(/\d{4}[-./年]\d{1,2}[-./月]\d{1,2}/)?.[0];
  return raw ? normalizeDateText(raw) : null;
}

function normalizeDateText(value: string): string {
  return value.replace(/[./]/g, "-").replace(/年|月/g, "-").replace(/-$/, "");
}

function makeCaptureId(sourceUrl: string, companyName: string): string {
  const idFromUrl = sourceUrl.match(/\/ent\/([^/?#]+)/)?.[1];
  if (idFromUrl) {
    return idFromUrl;
  }

  return `company-${companyName || sourceUrl}`.replace(/\s+/g, "-");
}

function cleanText(value: string | null | undefined): string {
  return value?.normalize("NFKC").replace(/\s+/g, " ").trim() ?? "";
}

function uniqueTexts(values: string[]): string[] {
  const seen = new Set<string>();
  const results: string[] = [];
  for (const value of values.map(cleanText).filter(Boolean)) {
    const key = value.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(value);
    }
  }
  return results;
}

function uniqueExecutives(executives: Array<{ name: string; role: string | null }>): Array<{ name: string; role: string | null }> {
  const seen = new Set<string>();
  const results: Array<{ name: string; role: string | null }> = [];
  for (const executive of executives) {
    const name = normalizePersonText(executive.name);
    const role = cleanText(executive.role);
    const key = `${name}|${role}`;
    if (!name || seen.has(key)) {
      continue;
    }

    seen.add(key);
    results.push({ name, role: role || null });
  }
  return results;
}

function isPersonLabel(labels: readonly string[]): boolean {
  return labels.includes("法定代表人") || labels.includes("负责人");
}

function extractPersonNameFromElement(element: Element | null | undefined): string {
  if (!element) {
    return "";
  }

  const link = element?.querySelector<HTMLAnchorElement>('a[href*="personName="]');
  const rawName = link ? new URL(link.href, element.ownerDocument.location.href).searchParams.get("personName") : "";
  return normalizePersonText(rawName ?? "");
}
