import type {
  ActualControllerInfo,
  AdministrativeLicense,
  AddressRecord,
  AnnualReportLink,
  BeneficialOwnerInfo,
  BeneficialShareholderInfo,
  BiddingRecord,
  BranchInfo,
  CompanyCapture,
  CustomerRecord,
  EquityInvestment,
  GroupAffiliation,
  PartnerInfo,
  ShareholderDetail,
  ShareholderEntityType,
} from "../shared/types";

interface TableData {
  headers: string[];
  rows: string[][];
}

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
      annualReportLinks: statusOf(annualReportLinks.length, "企业年报"),
    },
  };
}

export async function collectRiskbirdBusinessInfo(
  document: Document,
  waitMs = 300,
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
    await waitForBusinessReady(document, waitMs > 0 ? Math.max(2500, waitMs * 8) : 0);
  }
  const pending = businessTablesPending(document);
  const rendered = businessPageRendered(document);
  if (waitMs > 0 && (pending || !rendered)) {
    warnings.push("经营信息页签数据未返回或仍在加载，招投标/行政许可/客户/年报链接可能不完整");
  }
  const fields = extractRiskbirdV2Fields(document, cleanText(document.body?.textContent), null, []);
  if (!alreadyActive && originalTab) {
    originalTab.click();
    await sleep(waitMs);
  }
  view?.scrollTo(originalScrollX, originalScrollY);
  return {
    fields: {
      biddingRecords: fields.biddingRecords ?? [],
      administrativeLicenses: fields.administrativeLicenses ?? [],
      customers: fields.customers ?? [],
      annualReportLinks: fields.annualReportLinks ?? [],
      moduleStatus: fields.moduleStatus
        ? {
            biddingRecords: fields.moduleStatus.biddingRecords,
            administrativeLicenses: fields.moduleStatus.administrativeLicenses,
            customers: fields.moduleStatus.customers,
            annualReportLinks: fields.moduleStatus.annualReportLinks,
          }
        : undefined,
    },
    warnings,
  };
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

function statusOf(count: number, name: string): { state: "loaded" | "empty"; expected: null; collected: number; note?: string } {
  return count > 0
    ? { state: "loaded", expected: null, collected: count }
    : { state: "empty", expected: null, collected: 0, note: `${name}未显示数据（可能为 0 条、需切换标签或当前版本尚未加载）` };
}

function collectTables(document: Document): TableData[] {
  return Array.from(document.querySelectorAll("table"))
    .map((table) => {
      const headerCells = Array.from(table.querySelectorAll("thead th, thead td"));
      const headers =
        headerCells.length > 0
          ? headerCells.map(cleanCellText)
          : Array.from(table.querySelectorAll("tbody tr:first-child th, tbody tr:first-child td")).map(cleanCellText);
      const rows = Array.from(table.querySelectorAll("tbody tr")).map((row) =>
        Array.from(row.querySelectorAll("td, th")).map(cleanCellText),
      );
      return { headers, rows };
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
    for (const row of table.rows) {
      const title = cellValue(row, titleIndex);
      if (title) {
        results.push({
          title,
          role: cellValue(row, roleIndex),
          tenderer: cellValue(row, tendererIndex),
          announceType: cellValue(row, typeIndex),
          region: cellValue(row, regionIndex),
          date: cellValue(row, dateIndex),
          content: cellValue(row, contentIndex),
        });
      }
    }
  }
  return dedupeBy(results, (item) => `${item.title}|${item.tenderer ?? ""}|${item.date ?? ""}`);
}

function extractAdministrativeLicenses(tables: TableData[]): AdministrativeLicense[] {
  const results: AdministrativeLicense[] = [];
  for (const table of tables) {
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
    if (change.before) {
      records.push({ address: change.before, kind: "historical", date: change.date, sourceSection: `变更信息-${change.item}-变更前` });
    }
    if (change.after) {
      records.push({ address: change.after, kind: "historical", date: change.date, sourceSection: `变更信息-${change.item}-变更后` });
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
