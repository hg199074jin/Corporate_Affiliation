import type {
  ActualControllerInfo,
  AddressRecord,
  BeneficialOwnerInfo,
  BranchInfo,
  ChangeRecord,
  CompanyCapture,
  DataSource,
  EquityInvestment,
  FinancingRecord,
  GuaranteeRecord,
  IntellectualPropertyRecord,
  JudicialRecord,
  ModuleCaptureStatus,
  ShareholderDetail,
  WebsiteRecord,
} from "../shared/types";

type ExecutiveInfo = CompanyCapture["executives"][number];

export interface CicpaCaptureOptions {
  maxSecondaryPages?: number;
  waitMs?: number;
}

interface MatrixRow {
  cells: string[];
  text: string;
  links: string[];
}

interface MatrixTable {
  headers: string[];
  rows: MatrixRow[];
}

const clean = (value: string | null | undefined): string => (value ?? "").replace(/\s+/g, " ").trim();
const cell = (row: MatrixRow, index: number): string => clean(row.cells[index] ?? "");
const isRiskbirdPlaceholder = (value: string): boolean => /^(--|-|—|暂无|无)$/.test(value);

function findFrameDocument(document: Document): Document | null {
  const iframe = document.querySelector<HTMLIFrameElement>(
    "iframe.snapshot-company, iframe[src*='company.html'], iframe[src*='librarypublic/company']",
  );
  return iframe?.contentDocument ?? null;
}

function extractOrgId(document: Document, frame: Document): string {
  const iframe = document.querySelector<HTMLIFrameElement>(
    "iframe.snapshot-company, iframe[src*='company.html'], iframe[src*='librarypublic/company']",
  );
  const sources = [iframe?.src ?? "", document.location.href];
  for (const source of sources) {
    const match = source.match(/[?&]orgid=([^&#]+)/i);
    if (match) {
      return decodeURIComponent(match[1]);
    }
  }
  return frame.title.replace(/[-—_].*$/, "").trim();
}

function topBoxes(frame: Document): Element[] {
  return Array.from(frame.querySelectorAll(".box")).filter((box) => !box.parentElement?.closest(".box"));
}

function findBox(frame: Document, title: string): Element | null {
  return (
    topBoxes(frame).find((box) => clean(box.textContent).startsWith(title)) ??
    topBoxes(frame).find((box) => clean(box.textContent).includes(title)) ??
    null
  );
}

function parseMatrixTable(box: Element): MatrixTable | null {
  const tables = Array.from(box.querySelectorAll("table"));
  const headerTable = tables.find((table) => table.querySelectorAll("thead th, th").length > 0);
  if (!headerTable) {
    return null;
  }
  const headers = Array.from(headerTable.querySelectorAll("thead th, th")).map((item) => clean(item.textContent));
  const dataTable =
    tables.find((table) => table !== headerTable && table.querySelectorAll("tbody tr").length > 0) ?? headerTable;
  const rows = Array.from(dataTable.querySelectorAll("tbody tr")).map((tr) => {
    const cells = Array.from(tr.querySelectorAll("td")).map((td) => clean(td.textContent));
    const links = Array.from(tr.querySelectorAll<HTMLAnchorElement>("a[href]"))
      .map((a) => a.href || a.getAttribute("href") || "")
      .filter(Boolean);
    return { cells, text: clean(tr.textContent), links };
  });
  return { headers, rows };
}

function columnIndex(headers: string[], patterns: RegExp[]): number {
  return headers.findIndex((header) => patterns.some((pattern) => pattern.test(header)));
}

function rowValue(row: MatrixRow, headers: string[], patterns: RegExp[]): string {
  const index = columnIndex(headers, patterns);
  return index >= 0 ? cell(row, index) : "";
}

function parsePercent(value: string): number | null {
  if (!value || isRiskbirdPlaceholder(value)) {
    return null;
  }
  const matched = value.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!matched) {
    return null;
  }
  const numeric = Number(matched[0]);
  return Number.isFinite(numeric) ? (value.includes("%") ? numeric : numeric) : null;
}

function normalizedList(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/[;；,，]/)
        .map((item) => item.trim())
        .filter((item) => item && !isRiskbirdPlaceholder(item)),
    ),
  );
}

function parseKeyValueBox(box: Element): Map<string, string> {
  const result = new Map<string, string>();
  for (const table of Array.from(box.querySelectorAll("table"))) {
    for (const tr of Array.from(table.querySelectorAll("tbody tr, tr"))) {
      const cells = Array.from(tr.querySelectorAll("td, th")).map((td) => clean(td.textContent));
      for (let index = 0; index + 1 < cells.length; index += 2) {
        const label = cells[index].replace(/[:：]$/, "");
        const value = cells[index + 1];
        if (label && value && !result.has(label)) {
          result.set(label, value);
        }
      }
    }
  }
  return result;
}

function boxHeadingCount(box: Element, title: string): number | null {
  const text = clean(box.textContent);
  if (!text.startsWith(title)) {
    return null;
  }
  const match = text.slice(title.length).match(/^(\d+)/);
  return match ? Number(match[1]) : null;
}

function statusForBox(box: Element | null, title?: string): ModuleCaptureStatus {
  if (!box) {
    return {
      state: "missing",
      expected: null,
      collected: 0,
      pages: null,
      visitedPages: 0,
      retryable: true,
      note: "中注协页面未显示该模块",
    };
  }
  const matrix = parseMatrixTable(box);
  const rows = matrix?.rows.length ?? 0;
  const expected = title ? boxHeadingCount(box, title) : null;
  const nextDisabled = Array.from(box.querySelectorAll(".pagenav-fn")).every(
    (item) => clean(item.textContent).includes("后一页") && item.classList.contains("disabled"),
  );
  const hasNext = Array.from(box.querySelectorAll(".pagenav-fn")).some(
    (item) => clean(item.textContent).includes("后一页") && !item.classList.contains("disabled"),
  );
  const incomplete =
    (expected !== null && rows < expected) ||
    hasNext ||
    (expected === null && rows === 0 && !nextDisabled);
  if (rows === 0 && (expected === 0 || !incomplete)) {
    return {
      state: "empty",
      expected: expected ?? 0,
      collected: 0,
      pages: 0,
      visitedPages: 0,
      timeRange: null,
    };
  }
  return {
    state: incomplete ? "partial" : "loaded",
    expected: expected ?? rows,
    collected: rows,
    pages: incomplete ? null : rows > 0 ? 1 : 0,
    visitedPages: rows > 0 ? 1 : 0,
    retryable: incomplete ? true : undefined,
    note: incomplete
      ? `当前仅提取中注协页面首屏可见记录${expected !== null ? `（页面显示总数${expected}）` : ""}；后续分页未采集，不能视为完整`
      : undefined,
    timeRange: null,
  };
}

function statusFromParsed(box: Element | null, title: string, collected: number): ModuleCaptureStatus {
  const expected = box ? boxHeadingCount(box, title) : null;
  const hasNext = Boolean(
    box &&
      Array.from(box.querySelectorAll(".pagenav-fn")).some(
        (item) => clean(item.textContent).includes("后一页") && !item.classList.contains("disabled"),
      ),
  );
  const incomplete = (expected !== null && collected < expected) || hasNext;
  if (collected === 0 && !incomplete) {
    return { state: expected === 0 ? "empty" : "empty", expected: expected ?? 0, collected: 0, pages: 0, visitedPages: 0, timeRange: null };
  }
  return {
    state: incomplete ? "partial" : "loaded",
    expected: expected ?? collected,
    collected,
    pages: incomplete ? null : 1,
    visitedPages: collected > 0 ? 1 : 0,
    retryable: incomplete ? true : undefined,
    note: incomplete
      ? `当前仅提取中注协页面首屏可见记录${expected !== null ? `（页面显示总数${expected}）` : ""}；后续分页未采集，不能视为完整`
      : undefined,
    timeRange: null,
  };
}

function combinedStatus(entries: Array<[Element | null, string]>, collected: number): ModuleCaptureStatus {
  const present = entries.filter(([box]) => Boolean(box)) as Array<[Element, string]>;
  if (present.length === 0) {
    return {
      state: "missing",
      expected: null,
      collected: 0,
      pages: null,
      visitedPages: 0,
      retryable: true,
      note: "中注协页面未显示该模块",
    };
  }
  const statuses = present.map(([box, title]) => statusForBox(box, title));
  const expected = statuses.reduce((sum, item) => sum + (item.expected ?? item.collected), 0);
  const partial = statuses.some((item) => item.state === "partial");
  const state = partial || collected < expected ? "partial" : collected > 0 ? "loaded" : "empty";
  return {
    state,
    expected,
    collected,
    pages: state === "partial" ? null : collected > 0 ? 1 : 0,
    visitedPages: collected > 0 ? 1 : 0,
    retryable: state === "partial" ? true : undefined,
    note: state === "partial" ? "当前仅提取中注协页面首屏可见记录；后续分页未采集，不能视为完整" : undefined,
    timeRange: null,
  };
}

function shareholdersFrom(box: Element | null): ShareholderDetail[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row): ShareholderDetail | null => {
      const name = rowValue(row, matrix.headers, [/股东名称/, /发起人/, /^股东$/]);
      if (!name || isRiskbirdPlaceholder(name)) {
        return null;
      }
      const nature = rowValue(row, matrix.headers, [/股东性质/, /股东类别/]);
      const ratioText = rowValue(row, matrix.headers, [/持股比例/, /比例/]);
      const entityType = /个人|自然人/.test(nature)
        ? "natural"
        : /公司|企业|合伙|基金|证券|银行|机构|QFII/i.test(nature)
          ? "legal"
          : "unknown";
      return {
        name,
        entityType,
        ratio: parsePercent(ratioText),
        ratioText: ratioText || null,
        subscribedAmount: rowValue(row, matrix.headers, [/持股数量/, /认缴/]) || null,
        subscribedDate: null,
        paidAmount: rowValue(row, matrix.headers, [/实缴/]) || null,
        paidDate: null,
        benefitRatio: parsePercent(rowValue(row, matrix.headers, [/最终受益股份/])),
        sourceSection: "中注协-股东信息",
      } satisfies ShareholderDetail;
    })
    .filter((item): item is ShareholderDetail => Boolean(item));
}

function executivesFrom(box: Element | null): ExecutiveInfo[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row): ExecutiveInfo | null => {
      const name = rowValue(row, matrix.headers, [/^姓名$/, /姓名/]);
      if (!name || isRiskbirdPlaceholder(name)) {
        return null;
      }
      return {
        name,
        role: rowValue(row, matrix.headers, [/^职务$/, /职务/]) || null,
      };
    })
    .filter((item): item is ExecutiveInfo => Boolean(item));
}

function beneficialOwnersFrom(section: Element | null, title: string): BeneficialOwnerInfo[] {
  const box = section ? findNestedOrSelfBox(section, title) : null;
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row): BeneficialOwnerInfo | null => {
      const name = rowValue(row, matrix.headers, [/受益所有人名称/, /最终受益人名称/, /姓名/]);
      if (!name || isRiskbirdPlaceholder(name)) {
        return null;
      }
      return {
        name,
        benefitType: rowValue(row, matrix.headers, [/受益类型/]) || null,
        benefitRatio: parsePercent(rowValue(row, matrix.headers, [/最终受益股份/, /受益股份/])),
        roleType: rowValue(row, matrix.headers, [/任职类型/, /职务/]) || null,
        identification: rowValue(row, matrix.headers, [/判定理由/, /来源/]) || null,
        sourceSection: `中注协-${title}`,
      } satisfies BeneficialOwnerInfo;
    })
    .filter((item): item is BeneficialOwnerInfo => Boolean(item));
}

function findNestedOrSelfBox(root: Element, title: string): Element | null {
  const nested = Array.from(root.querySelectorAll(".box"));
  return nested.find((box) => clean(box.textContent).startsWith(title)) ?? root;
}

function actualControllersFrom(box: Element | null): ActualControllerInfo[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row): ActualControllerInfo | null => {
      const name = rowValue(row, matrix.headers, [/实际控制人/, /^姓名$/]);
      if (!name || isRiskbirdPlaceholder(name)) {
        return null;
      }
      return {
        name,
        kind: null,
        benefitRatio: parsePercent(rowValue(row, matrix.headers, [/持股比例/, /受益股份/])),
        votingRatio: null,
        sourceSection: "中注协-实际控制人",
      } satisfies ActualControllerInfo;
    })
    .filter((item): item is ActualControllerInfo => Boolean(item));
}

function investmentsFrom(box: Element | null, kind: "direct" | "controlled"): EquityInvestment[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row): EquityInvestment | null => {
      const companyName =
        kind === "controlled"
          ? rowValue(row, matrix.headers, [/参控股企业名称/, /企业名称/])
          : rowValue(row, matrix.headers, [/被投资企业名称/, /企业名称/]);
      if (!companyName || isRiskbirdPlaceholder(companyName)) {
        return null;
      }
      const ratioText =
        kind === "controlled"
          ? rowValue(row, matrix.headers, [/投资比例/])
          : rowValue(row, matrix.headers, [/出资比例/]);
      return {
        companyName,
        legalRepresentative: rowValue(row, matrix.headers, [/法人/, /法定代表人/]) || null,
        registeredCapital: rowValue(row, matrix.headers, [/注册资本/]) || null,
        establishmentDate: rowValue(row, matrix.headers, [/成立日期/]) || null,
        region: null,
        industry: null,
        directRatio: kind === "direct" ? parsePercent(ratioText) : null,
        totalRatio: parsePercent(ratioText),
        ratioText: ratioText || null,
      } satisfies EquityInvestment;
    })
    .filter((item): item is EquityInvestment => Boolean(item));
}

function branchesFrom(box: Element | null): BranchInfo[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row) => {
      const name = rowValue(row, matrix.headers, [/企业名称/, /分支机构名称/, /^名称$/]);
      if (!name || isRiskbirdPlaceholder(name)) {
        return null;
      }
      return {
        name,
        manager: rowValue(row, matrix.headers, [/负责人/]) || null,
        establishmentDate: rowValue(row, matrix.headers, [/成立日期/]) || null,
        status: rowValue(row, matrix.headers, [/经营状态/, /状态/]) || null,
      };
    })
    .filter((item): item is BranchInfo => Boolean(item));
}

function changesFrom(box: Element | null): ChangeRecord[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row) => {
      const date = rowValue(row, matrix.headers, [/变更日期/]);
      const item = rowValue(row, matrix.headers, [/变更项目/, /变更事项/]);
      if (!date || !item) {
        return null;
      }
      return {
        date,
        item,
        before: rowValue(row, matrix.headers, [/变更前/]),
        after: rowValue(row, matrix.headers, [/变更后/]),
      };
    })
    .filter((item): item is ChangeRecord => Boolean(item));
}

function websiteRecordsFrom(box: Element | null): WebsiteRecord[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row) => {
      const domain = rowValue(row, matrix.headers, [/^域名$/]);
      const website = rowValue(row, matrix.headers, [/^网址$/]) || domain;
      if (!domain && !website) {
        return null;
      }
      return {
        website,
        domain: (domain || website).replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase(),
        icpNumber: rowValue(row, matrix.headers, [/备案.*号/, /许可证号/]) || null,
        auditDate: rowValue(row, matrix.headers, [/审核日期/]) || null,
        rawText: row.text,
        sourceSection: "中注协-网站备案",
      } satisfies WebsiteRecord;
    })
    .filter((item): item is WebsiteRecord => Boolean(item));
}

function ipRecordsFrom(box: Element | null, kind: IntellectualPropertyRecord["kind"], section: string): IntellectualPropertyRecord[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row) => {
      const name = rowValue(row, matrix.headers, [/商标名称/, /专利名称/, /出质名称/, /名称/]);
      const identifier = rowValue(row, matrix.headers, [/注册号/, /申请公布号/, /登记证号/, /证书编号/]);
      if (!name || !identifier || isRiskbirdPlaceholder(identifier)) {
        return null;
      }
      return {
        kind,
        name,
        identifier,
        category: rowValue(row, matrix.headers, [/专利类型/, /分类/, /出质种类/]) || null,
        status: rowValue(row, matrix.headers, [/法律状态/, /出质状态/]) || null,
        date:
          rowValue(row, matrix.headers, [/申请日期/, /申请公布日/, /公示日期/, /发布日期/, /登记日期/]) || null,
        detailUrl: row.links.find((link) => !link.startsWith("javascript:")) ?? null,
        rawText: row.text,
        sourceSection: `中注协-${section}`,
      } satisfies IntellectualPropertyRecord;
    })
    .filter((item): item is IntellectualPropertyRecord => Boolean(item));
}

function judicialRecordsFrom(box: Element | null, section: string): JudicialRecord[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row) => {
      const caseNo = rowValue(row, matrix.headers, [/案号/, /案件编号/]) || null;
      const title = rowValue(row, matrix.headers, [/文书名称/, /公告标题/]) || null;
      if (!caseNo && !title) {
        return null;
      }
      return {
        category: section,
        caseNo,
        title,
        parties: rowValue(row, matrix.headers, [/当事人/, /案件身份/]) || null,
        court: rowValue(row, matrix.headers, [/法院/]) || null,
        date: rowValue(row, matrix.headers, [/发布日期/, /刊登日期/, /开庭时间/, /立案日期/]) || null,
        detailUrl: row.links.find((link) => !link.startsWith("javascript:")) ?? null,
        rawText: row.text,
        sourceSection: `中注协-${section}`,
      } satisfies JudicialRecord;
    })
    .filter((item): item is JudicialRecord => Boolean(item));
}

function guaranteeRecordFrom(box: Element | null, section: string): GuaranteeRecord[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row) => {
      const party =
        rowValue(row, matrix.headers, [/出质人/, /抵押人/, /担保方/]) || null;
      const counterparty =
        rowValue(row, matrix.headers, [/质权人/, /抵押权人/, /被担保方/]) || null;
      if (!party && !counterparty) {
        return null;
      }
      const kind =
        section.includes("出质") ? "equityPledge" : section.includes("抵押") ? "chattelMortgage" : "guarantee";
      return {
        kind,
        party,
        counterparty,
        subject: rowValue(row, matrix.headers, [/出质标的/, /所有权或使用权归属/, /担保标的/]) || null,
        amount: rowValue(row, matrix.headers, [/被担保主债权数额/, /出质股权数额/, /担保金额/]) || null,
        startDate:
          rowValue(row, matrix.headers, [/设立登记日期/, /登记日期/, /担保起始日期/, /债务人履行债务期限/]) || null,
        endDate: rowValue(row, matrix.headers, [/担保终止日期/]) || null,
        status: rowValue(row, matrix.headers, [/^状态$/, /担保类型/]) || null,
        rawText: row.text,
        sourceSection: `中注协-${section}`,
      } satisfies GuaranteeRecord;
    })
    .filter((item): item is GuaranteeRecord => Boolean(item));
}

function financingRecordsFrom(box: Element | null): FinancingRecord[] {
  const matrix = box ? parseMatrixTable(box) : null;
  if (!matrix) {
    return [];
  }
  return matrix.rows
    .map((row): FinancingRecord | null => {
      const title = rowValue(row, matrix.headers, [/事件标题/, /标题/]);
      if (!title) {
        return null;
      }
      return {
        financingParty: rowValue(row, matrix.headers, [/融资方简称/, /融资方/]) || null,
        round: rowValue(row, matrix.headers, [/融资轮次/, /轮次/]) || null,
        valuation: rowValue(row, matrix.headers, [/公司估值/, /估值/]) || null,
        amount: null,
        eventDate: rowValue(row, matrix.headers, [/事件日期/, /披露日期/]) || null,
        title,
        rawText: row.text,
        sourceSection: "中注协-融资信息",
      } satisfies FinancingRecord;
    })
    .filter((item): item is FinancingRecord => Boolean(item));
}

function companyBasicsFrom(frame: Document): {
  basics: Map<string, string>;
  companyName: string;
  topContact: { phone: string; email: string; address: string; website: string };
} {
  const basicsBox = findBox(frame, "工商信息");
  const basics = basicsBox ? parseKeyValueBox(basicsBox) : new Map<string, string>();
  const title = clean(frame.title).replace(/[-—_]同花顺企业数据库.*$/, "");
  const bodyHead = clean(frame.body?.textContent).slice(0, 1200);
  const topPhone = bodyHead.match(/电话[：:]\s*([^\s]+)/)?.[1] ?? "";
  const topEmail = bodyHead.match(/邮箱[：:]\s*([^\s]+)/)?.[1] ?? "";
  const topAddress = bodyHead.match(/地址[：:]\s*(.{4,100}?)\s*(?:公司简介|$)/)?.[1] ?? "";
  const topWebsite = bodyHead.match(/官网[：:]\s*([^\s]+)/)?.[1] ?? "";
  return {
    basics,
    companyName: basics.get("企业名称") || title || "中注协企业",
    topContact: { phone: topPhone, email: topEmail, address: topAddress, website: topWebsite },
  };
}

export function extractCicpaFromDocument(document: Document, capturedAt = Date.now()): CompanyCapture {
  const frame = findFrameDocument(document);
  if (!frame) {
    throw new Error("未找到中注协企业快照 iframe");
  }
  const iframe = document.querySelector<HTMLIFrameElement>(
    "iframe.snapshot-company, iframe[src*='company.html'], iframe[src*='librarypublic/company']",
  );
  return extractCicpaFieldsFromFrame(frame, {
    capturedAt,
    sourceUrl: document.location.href,
    sourceFrameUrl: iframe?.src ?? "",
    orgId: extractOrgId(document, frame),
  });
}

export function extractCicpaFieldsFromFrame(
  frame: Document,
  metadata: { capturedAt?: number; sourceUrl?: string; sourceFrameUrl?: string; orgId?: string } = {},
): CompanyCapture {
  const capturedAt = metadata.capturedAt ?? Date.now();
  const { basics, companyName, topContact } = companyBasicsFrom(frame);
  const getBasic = (...labels: string[]): string => {
    for (const label of labels) {
      const value = basics.get(label);
      if (value && !isRiskbirdPlaceholder(value)) {
        return value;
      }
    }
    return "";
  };
  const phones = normalizedList(getBasic("电话") || topContact.phone);
  const emails = normalizedList(getBasic("邮件地址", "电子邮件", "邮箱") || topContact.email);
  const website = getBasic("网址", "公司网站") || topContact.website || null;
  const address = getBasic("企业地址", "注册地址", "办公地址") || topContact.address || null;
  const creditCode = getBasic("统一社会信用代码") || null;
  const orgId = metadata.orgId ?? frame.title.replace(/[-—_].*$/, "").trim();
  const status = getBasic("经营状态") || null;
  const formerNames = normalizedList(getBasic("曾用名"));
  const capital = getBasic("注册资本");
  const type = getBasic("公司类型");
  const legal = getBasic("法定代表人");
  const established = getBasic("成立日期");
  const scope = getBasic("经营范围");
  const moduleStatus: Record<string, ModuleCaptureStatus> = {};
  const recordStatus = (key: string, box: Element | null, title?: string, collectedOverride?: number): void => {
    if (box) {
      moduleStatus[key] =
        collectedOverride !== undefined && title
          ? statusFromParsed(box, title, collectedOverride)
          : statusForBox(box, title);
    }
  };
  const shareholdersBox = findBox(frame, "股东信息");
  const shareholders = shareholdersFrom(shareholdersBox);
  recordStatus("shareholders", shareholdersBox, "股东信息", shareholders.length);
  const executivesBox = findBox(frame, "主要人员");
  const executives = executivesFrom(executivesBox);
  recordStatus("executives", executivesBox, "主要人员", executives.length);
  const beneficialOwnerBox = findBox(frame, "受益所有人");
  const beneficialOwners = beneficialOwnersFrom(
    beneficialOwnerBox,
    "受益所有人",
  );
  if (beneficialOwners.length === 0) {
    beneficialOwners.push(...beneficialOwnersFrom(findBox(frame, "最终受益人"), "最终受益人"));
  }
  recordStatus(
    "beneficialOwners",
    beneficialOwnerBox ?? findBox(frame, "最终受益人"),
    "受益所有人",
    beneficialOwners.length,
  );
  const actualControllersBox = findBox(frame, "实际控制人");
  const actualControllers = actualControllersFrom(actualControllersBox);
  recordStatus("actualControllers", actualControllersBox, "实际控制人", actualControllers.length);
  const controlledBox = findBox(frame, "参控股企业");
  const directBox = findBox(frame, "对外投资");
  const investments = [...investmentsFrom(directBox, "direct"), ...investmentsFrom(controlledBox, "controlled")];
  const outboundInvestments = Array.from(
    new Map(investments.map((item) => [item.companyName, item])).values(),
  );
  recordStatus("outboundInvestments", controlledBox ?? directBox, "参控股企业", outboundInvestments.length);
  const branchesBox = findBox(frame, "分支机构");
  const branches = branchesFrom(branchesBox);
  recordStatus("branches", branchesBox, "分支机构", branches.length);
  const changeBox = findBox(frame, "变更记录");
  const changeRecords = changesFrom(changeBox);
  recordStatus("changeRecords", changeBox, "变更记录", changeRecords.length);
  const websiteBox = findBox(frame, "网站备案");
  const websiteRecords = websiteRecordsFrom(websiteBox);
  recordStatus("websiteRecords", websiteBox, "网站备案", websiteRecords.length);
  const ipBoxEntries: Array<[Element | null, string]> = [
    [findBox(frame, "商标信息"), "商标信息"],
    [findBox(frame, "专利信息"), "专利信息"],
    [findBox(frame, "作品著作权"), "作品著作权"],
    [findBox(frame, "软件著作权"), "软件著作权"],
    [findBox(frame, "知识产权出质"), "知识产权出质"],
  ];
  const intellectualPropertyRecords = [
    ...ipRecordsFrom(ipBoxEntries[0][0], "trademark", "商标信息"),
    ...ipRecordsFrom(ipBoxEntries[1][0], "patent", "专利信息"),
    ...ipRecordsFrom(ipBoxEntries[2][0], "copyright", "作品著作权"),
    ...ipRecordsFrom(ipBoxEntries[3][0], "copyright", "软件著作权"),
    ...ipRecordsFrom(ipBoxEntries[4][0], "ipPledge", "知识产权出质"),
  ];
  if (intellectualPropertyRecords.length > 0 || ipBoxEntries.some(([box]) => box)) {
    moduleStatus.intellectualPropertyRecords = combinedStatus(ipBoxEntries, intellectualPropertyRecords.length);
  }
  const judicialEntries: Array<[Element | null, string]> = [
    [findBox(frame, "被执行人"), "被执行人"],
    [findBox(frame, "裁判文书"), "裁判文书"],
    [findBox(frame, "法院公告"), "法院公告"],
    [findBox(frame, "开庭公告"), "开庭公告"],
    [findBox(frame, "送达公告"), "送达公告"],
    [findBox(frame, "立案信息"), "立案信息"],
  ];
  const judicialRecords = [
    ...judicialRecordsFrom(judicialEntries[0][0], "被执行人"),
    ...judicialRecordsFrom(judicialEntries[1][0], "裁判文书"),
    ...judicialRecordsFrom(judicialEntries[2][0], "法院公告"),
    ...judicialRecordsFrom(judicialEntries[3][0], "开庭公告"),
    ...judicialRecordsFrom(judicialEntries[4][0], "送达公告"),
    ...judicialRecordsFrom(judicialEntries[5][0], "立案信息"),
  ];
  if (judicialRecords.length > 0 || judicialEntries.some(([box]) => box)) {
    moduleStatus.judicialRecords = combinedStatus(judicialEntries, judicialRecords.length);
  }
  const guaranteeEntries: Array<[Element | null, string]> = [
    [findBox(frame, "股权出质"), "股权出质"],
    [findBox(frame, "动产抵押"), "动产抵押"],
    [findBox(frame, "担保信息"), "担保信息"],
  ];
  const guaranteeRecords = [
    ...guaranteeRecordFrom(guaranteeEntries[0][0], "股权出质"),
    ...guaranteeRecordFrom(guaranteeEntries[1][0], "动产抵押"),
    ...guaranteeRecordFrom(guaranteeEntries[2][0], "担保信息"),
  ];
  if (guaranteeRecords.length > 0 || guaranteeEntries.some(([box]) => box)) {
    moduleStatus.guaranteeRecords = combinedStatus(guaranteeEntries, guaranteeRecords.length);
  }
  const financingBox = findBox(frame, "融资信息");
  const financingRecords = financingRecordsFrom(financingBox);
  if (financingBox) {
    moduleStatus.financingRecords = statusFromParsed(financingBox, "融资信息", financingRecords.length);
  }
  const frameUrl = metadata.sourceFrameUrl ?? frame.location?.href ?? "";
  const sourceUrl = metadata.sourceUrl ?? frame.location?.href ?? "";
  const source: DataSource = "cicpa";
  const capture: CompanyCapture = {
    id: `cicpa-${orgId || creditCode || companyName.replace(/\s+/g, "-")}`,
    companyName,
    shortName: companyName,
    status,
    statusAttention:
      status && /注销/.test(status)
        ? { kind: "cancellation", date: null, label: status, rawText: status }
        : status && /吊销/.test(status)
          ? { kind: "revocation", date: null, label: status, rawText: status }
          : null,
    establishmentDate: established || null,
    legalRepresentative: legal || null,
    address,
    phones,
    email: emails[0] ?? null,
    emails,
    website,
    shareholders: shareholders.map((item) => item.name),
    personnelChanges: [],
    changeRecords,
    executives,
    sourceUrl,
    source,
    sourceFrameUrl: frameUrl,
    capturedAt,
    missingFields: [],
    emptyFields: [],
    warnings: [],
    creditCode,
    companyType: type || null,
    registeredCapital: capital || null,
    businessScope: scope || null,
    formerNames,
    shareholderDetails: shareholders,
    actualControllers,
    beneficialOwners,
    outboundInvestments,
    branches,
    addressRecords: address
      ? [
          {
            address,
            kind: "registered",
            date: null,
            sourceSection: "中注协-工商信息",
            verificationStatus: "verified",
          } satisfies AddressRecord,
        ]
      : [],
    websiteRecords,
    intellectualPropertyRecords,
    judicialRecords,
    guaranteeRecords,
    financingRecords,
    moduleStatus,
  };
  return capture;
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

async function waitFor(check: () => boolean, timeoutMs: number, intervalMs = 120): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    if (check()) return true;
    if (Date.now() >= deadline) return false;
    await sleep(intervalMs);
  }
}

export async function captureCicpaCompany(
  document: Document,
  capturedAt = Date.now(),
  options: CicpaCaptureOptions = {},
): Promise<CompanyCapture> {
  const waitMs = options.waitMs ?? 120;
  const frame = await (async () => {
    await waitFor(() => Boolean(findFrameDocument(document)), 12000, 150);
    return findFrameDocument(document);
  })();
  if (!frame) {
    throw new Error("中注协企业快照 iframe 未加载完成");
  }
  await waitFor(
    () => Boolean(frame.body && clean(frame.body.textContent).length > 50),
    10000,
    150,
  );
  const hasBoxWithTitle = (titles: string[]): boolean =>
    topBoxes(frame).some((box) => {
      const text = clean(box.textContent);
      return titles.some((title) => text.startsWith(title));
    });
  const clickMain = async (name: string, probeTitles: string[]): Promise<boolean> => {
    if (hasBoxWithTitle(probeTitles)) {
      return true;
    }
    const tab = Array.from(frame.querySelectorAll<HTMLElement>(".main-tab-name")).find(
      (item) => clean(item.textContent) === name,
    );
    if (!tab) return false;
    tab.click();
    await waitFor(() => hasBoxWithTitle(probeTitles), 7000, 150);
    await sleep(waitMs);
    return hasBoxWithTitle(probeTitles);
  };
  const warnings: string[] = [];
  if (!(await clickMain("基本信息", ["工商信息"]))) {
    throw new Error("中注协企业快照基本信息栏目加载失败");
  }
  const capture = extractCicpaFromDocument(document, capturedAt);
  const mainProbes: Array<[string, string[], string[]]> = [
    ["知识产权", ["网站备案", "专利信息", "商标信息", "作品著作权", "软件著作权", "知识产权出质"], ["websiteRecords", "intellectualPropertyRecords"]],
    ["司法风险", ["被执行人", "裁判文书", "法院公告", "开庭公告", "送达公告", "立案信息"], ["judicialRecords"]],
    ["经营风险", ["股权出质", "行政处罚", "动产抵押", "担保信息"], ["guaranteeRecords"]],
    ["企业发展", ["企业年报", "融资信息", "核心团队", "企业业务", "竞品信息"], ["financingRecords"]],
  ];
  for (const [name, probeTitles, statusKeys] of mainProbes) {
    const tab = Array.from(frame.querySelectorAll<HTMLElement>(".main-tab-name")).find(
      (item) => clean(item.textContent) === name,
    );
    if (!tab) {
      warnings.push(`中注协未找到栏目：${name}`);
      continue;
    }
    tab.click();
    const loaded = await waitFor(() => hasBoxWithTitle(probeTitles), 5000, 150);
    if (!loaded) {
      warnings.push(`中注协栏目加载超时：${name}；未取得部分不能视为0条`);
      continue;
    }
    await sleep(waitMs);
    const partial = extractCicpaFromDocument(document, capturedAt);
    capture.websiteRecords = mergeBy([...(capture.websiteRecords ?? []), ...(partial.websiteRecords ?? [])], (item) => `${item.domain}|${item.icpNumber ?? ""}`);
    capture.intellectualPropertyRecords = mergeBy([...(capture.intellectualPropertyRecords ?? []), ...(partial.intellectualPropertyRecords ?? [])], (item) => `${item.kind}|${item.identifier}`);
    capture.judicialRecords = mergeBy([...(capture.judicialRecords ?? []), ...(partial.judicialRecords ?? [])], (item) => `${item.category}|${item.caseNo ?? ""}|${item.title ?? ""}|${item.date ?? ""}`);
    capture.guaranteeRecords = mergeBy([...(capture.guaranteeRecords ?? []), ...(partial.guaranteeRecords ?? [])], (item) => `${item.kind}|${item.party ?? ""}|${item.counterparty ?? ""}|${item.startDate ?? ""}`);
    capture.financingRecords = mergeBy([...(capture.financingRecords ?? []), ...(partial.financingRecords ?? [])], (item) => `${item.eventDate ?? ""}|${item.title}`);
    const nextStatus = { ...(capture.moduleStatus ?? {}) };
    for (const key of statusKeys) {
      if (partial.moduleStatus?.[key]) {
        nextStatus[key] = partial.moduleStatus[key];
      }
    }
    capture.moduleStatus = nextStatus;
  }
  capture.warnings = Array.from(new Set([...(capture.warnings ?? []), ...warnings]));
  return capture;
}

function mergeBy<T>(items: T[], keyFn: (item: T) => string): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const key = keyFn(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}
