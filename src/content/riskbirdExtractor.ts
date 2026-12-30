import { riskbirdLabelKeywords, riskbirdSelectors } from "./riskbirdSelectors";
import { extractRiskbirdV2Fields, readRiskbirdMenuCounts } from "./riskbirdV2Extractor";
import { findStatusAttentionMatch } from "../shared/labels";
import { makeCompanyShortName, normalizePersonName, normalizePhoneList } from "../shared/normalize";
import type {
  ChangeRecord,
  CompanyCapture,
  ModuleCaptureStatus,
  PersonnelChangeRecord,
  PersonnelRoleCategory,
  ShareholderChangeRecord,
  StatusAttention,
} from "../shared/types";

const REQUIRED_FIELDS: Array<keyof Pick<
  CompanyCapture,
  "companyName" | "status" | "establishmentDate" | "legalRepresentative" | "address" | "phones" | "email" | "executives"
>> = ["companyName", "status", "establishmentDate", "legalRepresentative", "address", "phones", "email", "executives"];
const PHONE_MATCH_PATTERN = /(?:\+?86\s*)?(?:1(?:3\d|4[5-9]|5\d|6\d|7\d|8\d|9\d)\d{8}|0\d{2,4}[-\s]\d[\d\-*]{5,})/g;
const PHONE_DETECTION_PATTERN = /(?:\+?86\s*)?(?:1(?:3\d|4[5-9]|5\d|6\d|7\d|8\d|9\d)\d{8}|0\d{2,4}[-\s]\d[\d\-*]{5,})/;
const EMAIL_MATCH_PATTERN =
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+?\.(?:com\.cn|com|cn|net|org|edu|gov)(?=$|[^A-Z0-9._%+-]|[A-Z0-9._%+-]+@)/gi;
const EMAIL_DETECTION_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+?\.(?:com\.cn|com|cn|net|org|edu|gov)/i;
const DYNAMIC_SECTION_SETTLE_TIMEOUT_MS = 5000;
const DYNAMIC_SECTION_POLL_MS = 250;
const MORE_TRIGGER_PATTERN = /^更多\s*\d*$/;

export interface PreparedPersonnelChanges {
  records: PersonnelChangeRecord[];
  changeRecords: ChangeRecord[];
  shareholderChanges: ShareholderChangeRecord[];
  warnings: string[];
  coverage?: ModuleCaptureStatus;
}

export function extractRiskbirdCompany(
  document: Document,
  capturedAt = Date.now(),
  preparedPersonnelChanges?: PreparedPersonnelChanges,
): CompanyCapture {
  const sourceUrl = document.location.href;
  const pageText = getPageText(document);
  const companyName =
    extractCompanyNameFromHeader(document) ||
    getFirstText(document, riskbirdSelectors.companyName) ||
    extractCompanyNameFromText(pageText);
  const structuredStatus =
    normalizeStatusText(getFirstText(document, riskbirdSelectors.statusChip)) ||
    normalizeStatusText(extractByLabels(document, riskbirdLabelKeywords.status));
  const status = structuredStatus || normalizeStatusText(extractTextValue(pageText, riskbirdLabelKeywords.status));
  const legalRepresentative =
    normalizePersonText(extractByLabels(document, riskbirdLabelKeywords.legalRepresentative)) ||
    normalizePersonText(extractTextValue(pageText, riskbirdLabelKeywords.legalRepresentative));
  const rawAddress =
    extractByLabels(document, riskbirdLabelKeywords.address) || extractTextValue(pageText, riskbirdLabelKeywords.address);
  const address = collapseRepeatedAddressPrefix(rawAddress);
  const emails = extractEmails(document, pageText);
  const email = emails[0] ?? null;
  const rawWebsite =
    extractByLabels(document, riskbirdLabelKeywords.website) || extractTextValue(pageText, riskbirdLabelKeywords.website);
  const website = normalizeWebsiteValue(rawWebsite);
  const phoneResult = extractPhones(document);
  const shareholders = extractShareholders(document);
  const executives = extractExecutives(document);
  const statusAttention = parseStatusAttention(status, pageText) ?? extractHeaderTagStatusAttention(document);
  const establishmentDate = extractEstablishmentDate(document, pageText);
  const personnelChanges = preparedPersonnelChanges ?? extractPersonnelChangesFromDocument(document);
  const v2Fields = extractRiskbirdV2Fields(document, pageText, address || null, personnelChanges.changeRecords ?? []);

  const capture: CompanyCapture = {
    ...v2Fields,
    id: makeCaptureId(sourceUrl, companyName),
    companyName,
    shortName: makeCompanyShortName(companyName),
    status: status || null,
    statusAttention,
    establishmentDate,
    legalRepresentative: legalRepresentative || null,
    address: address || null,
    phones: phoneResult.phones,
    email,
    emails,
    website,
    shareholders,
    personnelChanges: personnelChanges.records,
    changeRecords: personnelChanges.changeRecords ?? [],
    shareholderChanges: personnelChanges.shareholderChanges ?? [],
    executives,
    sourceUrl,
    capturedAt,
    missingFields: [],
    emptyFields: [],
    warnings: Array.from(new Set([...phoneResult.warnings, ...personnelChanges.warnings])),
  };

  if (!email && /邮箱\s*[:：]\s*暂无/.test(pageText)) {
    capture.emptyFields = [...(capture.emptyFields ?? []), "email"];
  }
  if (executives.length === 0 && /高级职员\s*0(?:\D|$)/.test(pageText)) {
    capture.emptyFields = [...(capture.emptyFields ?? []), "executives"];
  }
  capture.missingFields = REQUIRED_FIELDS.filter((field) => {
    const value = capture[field];
    const isEmpty = Array.isArray(value) ? value.length === 0 : !value;
    return isEmpty && !capture.emptyFields?.includes(field);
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
    if (!MORE_TRIGGER_PATTERN.test(text)) {
      return false;
    }
    return !Array.from(element.children).some((child) => MORE_TRIGGER_PATTERN.test(cleanText(child.textContent)));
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
      const structuredValues = getStructuredPopoverValues(popover);
      const hasPhone = structuredValues
        ? structuredValues.some((value) => isValidExtractedPhone(value))
        : containsPhoneNumber(text);
      const hasEmail = structuredValues
        ? structuredValues.some((value) => EMAIL_DETECTION_PATTERN.test(value))
        : containsEmail(text);
      if (hasPhone) {
        popover.setAttribute("data-riskbird-expanded-phone-popover", "true");
      }
      if (hasEmail) {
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
    /股东|高级职员|主要人员|变更信息/.test(cleanText(element.textContent)),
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

function extractCompanyNameFromHeader(document: Document): string {
  for (const selector of riskbirdSelectors.companyNameHeader) {
    const element = document.querySelector(selector);
    if (!element) {
      continue;
    }
    const directText = Array.from(element.childNodes)
      .filter((node) => node.nodeType === 3)
      .map((node) => node.textContent ?? "")
      .join(" ");
    const cleaned = cleanText(directText);
    if (cleaned) {
      return cleaned;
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

function extractEstablishmentDate(document: Document, pageText: string): string | null {
  const labelElements = Array.from(document.querySelectorAll<HTMLElement>("th, td, dt, .label"));
  for (const labelElement of labelElements) {
    const labelText = cleanText(labelElement.textContent);
    if (!riskbirdLabelKeywords.establishmentDate.some((label) => labelText === label)) {
      continue;
    }
    const valueElement = labelElement.nextElementSibling;
    if (!valueElement) {
      continue;
    }
    const normalized = normalizeExtractedDate(cleanupFieldValue(cleanText(valueElement.textContent), []));
    if (normalized) {
      return normalized;
    }
  }

  return normalizeExtractedDate(extractTextValue(pageText, riskbirdLabelKeywords.establishmentDate));
}

function normalizeExtractedDate(value: string): string | null {
  const matched = cleanText(value).match(/(\d{4})[-./年](\d{1,2})[-./月](\d{1,2})/);
  if (!matched) {
    return null;
  }
  return `${matched[1]}-${matched[2].padStart(2, "0")}-${matched[3].padStart(2, "0")}`;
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
  return Array.from(document.querySelectorAll<HTMLElement>('[data-riskbird-expanded-phone-popover="true"]')).flatMap(
    getPopoverTextValues,
  );
}

function extractEmailPopoverTexts(document: Document): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-riskbird-expanded-email-popover="true"]')).flatMap(
    getPopoverTextValues,
  );
}

function getStructuredPopoverValues(element: HTMLElement): string[] | null {
  const valueElements = Array.from(element.querySelectorAll<HTMLElement>(".contact-table .value-text"));
  if (valueElements.length === 0) {
    return null;
  }
  return valueElements.map((valueElement) => cleanText(valueElement.textContent)).filter(Boolean);
}

function getPopoverTextValues(element: HTMLElement): string[] {
  const structuredValues = getStructuredPopoverValues(element);
  if (structuredValues) {
    return structuredValues;
  }
  const text = cleanText(element.textContent);
  return text ? [text] : [];
}

function getPhonePopoverElements(document: Document): HTMLElement[] {
  const legacyPopovers = Array.from(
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
  const contactDialogs = Array.from(document.querySelectorAll<HTMLElement>(".el-overlay")).filter(
    (element) => element.querySelector(".contact-table") !== null,
  );

  return Array.from(new Set([...legacyPopovers, ...contactDialogs]));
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
  return /(在营|存续|正常|开业|迁出|注销|吊销|撤销|经营异常|停业|清算|其他)/.test(cleaned) ? cleaned : "";
}

function collapseRepeatedAddressPrefix(value: string): string {
  const trimmed = value.trim();
  const matched = trimmed.match(/^(.{4,40}?)\1/);
  return matched ? `${matched[1]}${trimmed.slice(matched[0].length)}` : trimmed;
}

function normalizeWebsiteValue(value: string): string | null {
  const cleaned = cleanupFieldValue(value, riskbirdLabelKeywords.website).replace(/^官网\s*[:：]\s*/, "").trim();
  if (!cleaned || /^(暂无|无|-|—|未披露)$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function extractHeaderTagStatusAttention(document: Document): StatusAttention | null {
  const tags = Array.from(document.querySelectorAll(".info-basic-tags .popover-tag"));
  for (const tag of tags) {
    const text = cleanText(tag.textContent);
    if (!text) {
      continue;
    }
    const matched = findStatusAttentionMatch(text);
    if (matched) {
      return { kind: matched[0], date: null, label: matched[1], rawText: text };
    }
  }
  return null;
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

  const matched = findStatusAttentionMatch(status);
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

interface ChangeTableInfo {
  table: HTMLTableElement;
  dateIndex: number;
  itemIndex: number;
  beforeIndex: number;
  afterIndex: number;
}

interface ChangeRow {
  date: string;
  item: string;
  before: string;
  after: string;
}

export function extractPersonnelChangesFromDocument(document: Document): PreparedPersonnelChanges {
  const changeTable = findChangeTable(document);
  if (!changeTable) {
    return {
      records: [],
      changeRecords: [],
      shareholderChanges: [],
      warnings: [],
      coverage: buildChangeCoverage(document, [], 0, 0, [], false),
    };
  }
  const rows = dedupeChangeRows(readChangeRows(changeTable));
  const parsed = parsePersonnelChangeRows(rows);
  return {
    ...parsed,
    changeRecords: buildRetainedChangeRecords(rows),
    shareholderChanges: parseShareholderChangeRows(rows),
    coverage: buildChangeCoverage(document, rows, 1, rows.length > 0 ? 1 : 0, parsed.warnings, true),
  };
}

export async function collectRiskbirdPersonnelChanges(
  document: Document,
  waitMs = 120,
): Promise<PreparedPersonnelChanges> {
  const changeTable = findChangeTable(document);
  if (!changeTable) {
    return {
      records: [],
      changeRecords: [],
      shareholderChanges: [],
      warnings: [],
      coverage: buildChangeCoverage(document, [], 0, 0, [], false),
    };
  }

  const scope: ParentNode = changeTable.table.closest(".xs-data-module-box") ?? document;
  const pages = Array.from(
    new Set(
      Array.from(scope.querySelectorAll<HTMLElement>(".el-pager li.number"))
        .map((button) => cleanText(button.textContent))
        .filter(Boolean),
    ),
  ).sort((left, right) => Number(left) - Number(right));
  const totalPages =
    pages.length > 0 ? Math.max(...pages.map((page) => Number(page)).filter((value) => Number.isFinite(value))) : 1;
  const warnings: string[] = [];
  const collectedRows: ChangeRow[] = [];
  let visitedPages = 0;

  await waitForChangeRows(changeTable, waitMs > 0 ? 1500 : 0);

  if (pages.length <= 1) {
    await expandFoldedChangeCells(changeTable.table, waitMs);
    const rows = dedupeChangeRows(readChangeRows(changeTable));
    const parsed = parsePersonnelChangeRows(rows);
    return {
      ...parsed,
      changeRecords: buildRetainedChangeRecords(rows),
      shareholderChanges: parseShareholderChangeRows(rows),
      coverage: buildChangeCoverage(
        document,
        rows,
        totalPages,
        rows.length > 0 ? 1 : 0,
        [...warnings, ...parsed.warnings],
        true,
      ),
    };
  }

  if (totalPages > pages.length) {
    warnings.push("变更信息分页列表未展示全部页码，采集可能不完整");
  }
  const originalPage = getActiveChangePage(scope) ?? pages[0];
  for (const page of pages) {
    if (getActiveChangePage(scope) !== page) {
      const button = findChangePageButton(scope, page);
      if (!button) {
        warnings.push(`变更信息分页 ${page} 不可点击，采集可能不完整`);
        continue;
      }
      const previousSignature = changeRowsSignature(changeTable);
      button.click();
      const ready = await waitForChangePage(scope, changeTable, page, previousSignature, waitMs > 0 ? 2000 : 0);
      if (!ready) {
        warnings.push("变更信息分页加载超时，采集可能不完整");
        continue;
      }
      if (waitMs > 0) {
        await wait(waitMs);
      }
    }
    await expandFoldedChangeCells(changeTable.table, waitMs);
    collectedRows.push(...readChangeRows(changeTable));
    visitedPages += 1;
  }

  if (getActiveChangePage(scope) !== originalPage) {
    const originalButton = findChangePageButton(scope, originalPage);
    if (originalButton) {
      const previousSignature = changeRowsSignature(changeTable);
      originalButton.click();
      await waitForChangePage(scope, changeTable, originalPage, previousSignature, waitMs > 0 ? 1500 : 0);
    }
  }

  const rows = dedupeChangeRows(collectedRows);
  const parsed = parsePersonnelChangeRows(rows);
  return {
    records: parsed.records,
    changeRecords: buildRetainedChangeRecords(rows),
    shareholderChanges: parseShareholderChangeRows(rows),
    warnings: Array.from(new Set([...warnings, ...parsed.warnings])),
    coverage: buildChangeCoverage(
      document,
      rows,
      totalPages,
      visitedPages,
      [...warnings, ...parsed.warnings],
      true,
    ),
  };
}

function buildChangeCoverage(
  document: Document,
  rows: ChangeRow[],
  totalPages: number,
  visitedPages: number,
  warnings: string[],
  hasTable: boolean,
): ModuleCaptureStatus {
  const menu = readRiskbirdMenuCounts(document).get("变更信息");
  const expected = menu?.expected ?? null;
  const rawUnknown = Boolean(menu?.rawCount && menu.rawCount.endsWith("+"));
  const dates = rows
    .map((row) => normalizeExtractedDate(row.date))
    .filter((value): value is string => Boolean(value))
    .sort();
  const timeRange = dates.length > 0 ? { start: dates[0], end: dates[dates.length - 1] } : null;
  const notes: string[] = [];
  if (rawUnknown) {
    notes.push("页面显示999+，实际总数未知");
  }
  let state: ModuleCaptureStatus["state"];
  if (menu?.expected === 0 && rows.length === 0) {
    state = "empty";
    notes.push("变更信息页面明确显示0条");
  } else if (warnings.length > 0) {
    state = rows.length > 0 ? "partial" : "timeout";
  } else if (!hasTable) {
    state = expected !== null && expected > 0 ? "unvisited" : "unknown";
    notes.push(
      expected !== null && expected > 0
        ? `变更信息页面显示${menu?.rawCount ?? expected}条，但未取得模块`
        : "变更信息未找到模块且页面未展示总数，不能确认是0条",
    );
  } else if (expected !== null && rows.length < expected) {
    state = rows.length > 0 ? "partial" : "timeout";
    notes.push(`页面显示总数${expected}条，已采${rows.length}条`);
  } else if (visitedPages < totalPages) {
    state = visitedPages > 0 ? "partial" : "timeout";
    notes.push(`已访问${visitedPages}/${totalPages}页`);
  } else if (rows.length > 0) {
    state = "loaded";
  } else if (expected === null && hasTable) {
    state = "empty";
  } else {
    state = "unknown";
  }
  return {
    state,
    expected,
    collected: rows.length,
    pages: totalPages > 0 ? totalPages : null,
    visitedPages,
    timeRange,
    retryable: state === "partial" || state === "timeout" || state === "unknown",
    note: notes.length > 0 ? notes.join("；") : undefined,
  };
}

function findChangeTable(document: Document): ChangeTableInfo | null {
  for (const table of Array.from(document.querySelectorAll<HTMLTableElement>("table"))) {
    const headers = getTableHeaders(table);
    const dateIndex = headers.findIndex((header) => header.includes("变更日期"));
    const itemIndex = headers.findIndex((header) => header.includes("变更事项"));
    const beforeIndex = headers.findIndex((header) => header === "变更前");
    const afterIndex = headers.findIndex((header) => header === "变更后");
    if (dateIndex >= 0 && itemIndex >= 0 && beforeIndex >= 0 && afterIndex >= 0) {
      return { table, dateIndex, itemIndex, beforeIndex, afterIndex };
    }
  }
  return null;
}

function readChangeRows(info: ChangeTableInfo): ChangeRow[] {
  return Array.from(info.table.querySelectorAll("tbody tr"))
    .map((row) => {
      const cells = Array.from(row.querySelectorAll("td, th")).map(readChangeCellText);
      return {
        date: cells[info.dateIndex] ?? "",
        item: cells[info.itemIndex] ?? "",
        before: cells[info.beforeIndex] ?? "",
        after: cells[info.afterIndex] ?? "",
      };
    })
    .filter((row) => row.date || row.item || row.before || row.after);
}

function readChangeCellText(cell: Element): string {
  const clone = cell.cloneNode(true) as Element;
  for (const button of Array.from(clone.querySelectorAll(".td-box-more-btn"))) {
    button.remove();
  }
  return cleanText(clone.textContent);
}

function getActiveChangePage(scope: ParentNode): string | null {
  const active = scope.querySelector<HTMLElement>(".el-pager li.is-active");
  return active ? cleanText(active.textContent) : null;
}

function findChangePageButton(scope: ParentNode, page: string): HTMLElement | undefined {
  return Array.from(scope.querySelectorAll<HTMLElement>(".el-pager li.number")).find(
    (button) => cleanText(button.textContent) === page,
  );
}

function changeRowsSignature(info: ChangeTableInfo): string {
  return readChangeRows(info)
    .map((row) => [row.date, row.item, row.before, row.after].join("|"))
    .join("||");
}

async function waitForChangeRows(info: ChangeTableInfo, timeoutMs: number): Promise<boolean> {
  if (readChangeRows(info).length > 0) {
    return true;
  }
  if (timeoutMs <= 0) {
    return false;
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 60));
    if (readChangeRows(info).length > 0) {
      return true;
    }
  }
  return false;
}

async function waitForChangePage(
  scope: ParentNode,
  info: ChangeTableInfo,
  page: string,
  previousSignature: string,
  timeoutMs: number,
): Promise<boolean> {
  const matches = (): boolean =>
    getActiveChangePage(scope) === page && changeRowsSignature(info) !== previousSignature;
  if (matches()) {
    return true;
  }
  if (timeoutMs <= 0) {
    return false;
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 60));
    if (matches()) {
      return true;
    }
  }
  return false;
}

async function expandFoldedChangeCells(table: HTMLTableElement, waitMs: number): Promise<void> {
  const buttons = Array.from(table.querySelectorAll<HTMLElement>(".td-box-more-btn")).filter((button) =>
    cleanText(button.textContent).includes("展开"),
  );
  if (buttons.length === 0) {
    return;
  }
  for (const button of buttons) {
    button.click();
  }
  if (waitMs > 0) {
    await wait(waitMs);
  }
}

function dedupeChangeRows(rows: ChangeRow[]): ChangeRow[] {
  const seen = new Set<string>();
  const results: ChangeRow[] = [];
  for (const row of rows) {
    const key = `${row.date}|${row.item}|${row.before}|${row.after}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push(row);
    }
  }
  return results;
}

function buildRetainedChangeRecords(rows: ChangeRow[]): ChangeRecord[] {
  return rows
    .filter((row) => {
      const item = cleanText(row.item);
      return classifyPersonnelRole(item) !== null || /住所|地址|经营场所/.test(item);
    })
    .map((row) => ({
      date: normalizeExtractedDate(row.date) ?? cleanText(row.date),
      item: cleanText(row.item),
      before: cleanText(row.before),
      after: cleanText(row.after),
    }));
}

function parseShareholderChangeRows(rows: ChangeRow[]): ShareholderChangeRecord[] {
  const records: ShareholderChangeRecord[] = [];
  for (const row of rows) {
    const item = cleanText(row.item);
    if (!/股东|投资方|投资人/.test(item)) {
      continue;
    }
    const date = normalizeExtractedDate(row.date);
    if (!date) {
      continue;
    }
    const before = cleanText(row.before);
    const after = cleanText(row.after);
    const beforeNames = parseShareholderNames(before);
    const afterNames = parseShareholderNames(after);
    const beforeKeys = new Set(beforeNames.map(normalizeNameKey));
    const afterKeys = new Set(afterNames.map(normalizeNameKey));
    const joined = afterNames.filter((name) => !beforeKeys.has(normalizeNameKey(name)));
    const left = beforeNames.filter((name) => !afterKeys.has(normalizeNameKey(name)));
    if (joined.length === 0 && left.length === 0) {
      continue;
    }
    records.push({ date, item, before, after, joined, left });
  }
  return records;
}

function parseShareholderNames(text: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const pattern = /(?:投资方|股东名称|股东|投资人)\s*[:：]\s*([^，,；;\s\[\]【】]+)/g;
  let matched: RegExpExecArray | null;
  while ((matched = pattern.exec(text)) !== null) {
    const name = cleanText(matched[1]);
    const key = normalizeNameKey(name);
    if (name && key && !seen.has(key)) {
      seen.add(key);
      names.push(name);
    }
  }
  if (names.length > 0) {
    return names;
  }
  return parsePersonnelNames(text);
}

function normalizeNameKey(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function parsePersonnelChangeRows(rows: ChangeRow[]): { records: PersonnelChangeRecord[]; warnings: string[] } {
  const records: PersonnelChangeRecord[] = [];
  const warnings: string[] = [];
  for (const row of rows) {
    const item = cleanText(row.item);
    const role = classifyPersonnelRole(item);
    if (!role) {
      continue;
    }
    const date = normalizeExtractedDate(row.date);
    if (!date) {
      warnings.push(`变更信息日期无法识别：${item}`);
      continue;
    }
    const before = cleanText(row.before);
    const after = cleanText(row.after);
    const beforeNames = parsePersonnelNames(before);
    const afterNames = parsePersonnelNames(after);
    const beforeKeys = new Set(beforeNames.map(normalizePersonName));
    const afterKeys = new Set(afterNames.map(normalizePersonName));
    const joined = afterNames.filter((name) => !beforeKeys.has(normalizePersonName(name)));
    const left = beforeNames.filter((name) => !afterKeys.has(normalizePersonName(name)));
    if (beforeNames.length === 0 && afterNames.length === 0) {
      warnings.push(`变更信息内容无法解析：${date} ${item}`);
    }
    records.push({ date, item, role, before, after, joined, left });
  }
  return { records, warnings };
}

function classifyPersonnelRole(item: string): PersonnelRoleCategory | null {
  if (item.includes("财务负责人")) {
    return "财务负责人";
  }
  if (item.includes("法定代表人") || item.includes("负责人")) {
    return "法定代表人";
  }
  if (item.includes("主要人员") || /董事|监事|经理/.test(item)) {
    return "主要人员";
  }
  return null;
}

function parsePersonnelNames(text: string): string[] {
  const cleaned = cleanText(text).replace(/[\[【（(]\s*(?:退出|新增)\s*[\]】）)]/g, " ");
  const names: string[] = [];
  const seen = new Set<string>();
  for (const rawToken of cleaned.split(/[\s,，、;；]+/)) {
    const token = rawToken.replace(/^[：:]+|[：:]+$/g, "").trim();
    if (!token || ["退出", "新增", "无", "暂无", "未知", "不适用"].includes(token)) {
      continue;
    }
    if (!/^[\u4e00-\u9fa5A-Za-z·]{1,20}$/.test(token)) {
      continue;
    }
    const key = token.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      names.push(token);
    }
  }
  return names;
}

function makeCaptureId(sourceUrl: string, companyName: string): string {
  try {
    const url = new URL(sourceUrl);
    const entid = url.searchParams.get("entid");
    if (entid) {
      return entid;
    }
    const pathSegment = url.pathname.match(/\/ent\/([^/]+)/)?.[1];
    if (pathSegment) {
      try {
        return decodeURIComponent(pathSegment).replace(/\.html$/i, "");
      } catch {
        return pathSegment;
      }
    }
  } catch {
    // Fall through to the company-name based identifier.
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
