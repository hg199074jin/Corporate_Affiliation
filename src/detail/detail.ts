import "./detail.css";
import { buildCopyConclusionText } from "../shared/conclusion";
import type {
  ComparisonResult,
  CompanyCapture,
  EvidenceItem,
  ExportExcelResult,
  HistoryGetResult,
  HistoryRecord,
  RiskLevel,
} from "../shared/types";

interface DetailElements {
  status: HTMLParagraphElement;
  emptyState: HTMLElement;
  recordView: HTMLElement;
  backButton: HTMLButtonElement;
  copyButton: HTMLButtonElement;
  exportButton: HTMLButtonElement;
  recordTitle: HTMLElement;
  recordTime: HTMLElement;
  recordCount: HTMLElement;
  riskBadge: HTMLElement;
  summaryText: HTMLElement;
  conclusionText: HTMLElement;
  warnings: HTMLElement;
  companyList: HTMLElement;
  evidenceTable: HTMLElement;
  rawTable: HTMLElement;
}

const elements: DetailElements = {
  status: getElement<HTMLParagraphElement>("detail-status"),
  emptyState: getElement<HTMLElement>("empty-state"),
  recordView: getElement<HTMLElement>("record-view"),
  backButton: getElement<HTMLButtonElement>("back-button"),
  copyButton: getElement<HTMLButtonElement>("copy-button"),
  exportButton: getElement<HTMLButtonElement>("export-button"),
  recordTitle: getElement<HTMLElement>("record-title"),
  recordTime: getElement<HTMLElement>("record-time"),
  recordCount: getElement<HTMLElement>("record-count"),
  riskBadge: getElement<HTMLElement>("risk-badge"),
  summaryText: getElement<HTMLElement>("summary-text"),
  conclusionText: getElement<HTMLElement>("conclusion-text"),
  warnings: getElement<HTMLElement>("warnings"),
  companyList: getElement<HTMLElement>("company-list"),
  evidenceTable: getElement<HTMLElement>("evidence-table"),
  rawTable: getElement<HTMLElement>("raw-table"),
};

let currentRecord: HistoryRecord | null = null;

elements.backButton.addEventListener("click", closeDetailPage);
elements.copyButton.addEventListener("click", copyConclusion);
elements.exportButton.addEventListener("click", exportExcel);

void bootstrap();

async function bootstrap(): Promise<void> {
  const recordId = getRecordIdFromUrl();
  if (!recordId) {
    showEmptyState("缺少记录编号，请从侧边栏历史记录打开。");
    return;
  }

  let response: HistoryGetResult;
  try {
    response = await sendMessage<HistoryGetResult>({ type: "history.get", recordId });
  } catch (error) {
    showEmptyState(`读取记录失败：${error instanceof Error ? error.message : "未知错误"}`);
    return;
  }

  if (!response.ok || !response.data.record) {
    showEmptyState("记录不存在或已被清理");
    return;
  }

  currentRecord = response.data.record;
  renderRecord(currentRecord);
}

function renderRecord(record: HistoryRecord): void {
  elements.emptyState.classList.add("hidden");
  elements.recordView.classList.remove("hidden");
  elements.status.textContent = "明细页已加载";

  const result = record.result;
  elements.recordTitle.textContent = record.title;
  elements.recordTime.textContent = `生成时间：${formatDateTime(record.createdAt)}`;
  elements.recordCount.textContent = `涉及 ${result.companies.length} 家企业`;
  renderRiskBadge(result.riskLevel);
  elements.summaryText.textContent = result.summary;
  elements.conclusionText.textContent = result.conclusion;
  elements.warnings.innerHTML = renderWarnings(result);

  elements.copyButton.disabled = false;
  elements.exportButton.disabled = false;

  elements.companyList.innerHTML = result.companies.map(renderCompanyCard).join("");
  elements.evidenceTable.innerHTML = renderEvidenceTable(result.evidence);
  elements.rawTable.innerHTML = renderRawTable(result.companies);
}

function showEmptyState(message: string): void {
  elements.emptyState.classList.remove("hidden");
  elements.recordView.classList.add("hidden");
  elements.status.textContent = message;
  elements.copyButton.disabled = true;
  elements.exportButton.disabled = true;
}

function renderCompanyCard(company: CompanyCapture): string {
  const statusChip = company.status
    ? `<span class="chip ${company.statusAttention ? "chip-warning" : ""}">${escapeHtml(company.status)}${
        company.statusAttention?.date ? `（${escapeHtml(company.statusAttention.date)}）` : ""
      }</span>`
    : "";
  const missingChips = company.missingFields.map((field) => `<span class="chip chip-warning">缺失 ${escapeHtml(field)}</span>`).join("");
  const warningChips = company.warnings.map((warning) => `<span class="chip chip-warning">${escapeHtml(warning)}</span>`).join("");
  const executives = company.executives
    .map((person) => `${escapeHtml(person.name)}${person.role ? `（${escapeHtml(person.role)}）` : ""}`)
    .join("、");
  const emails = getEmails(company).join("、");
  const shareholders = (company.shareholders ?? []).join("、");

  return `
    <article class="company-card">
      <div class="company-head">
        <h3>${escapeHtml(company.companyName || "未命名企业")}</h3>
        <p class="meta">${escapeHtml(company.shortName)}</p>
      </div>
      <dl class="company-info">
        <div><dt>法定代表人</dt><dd>${escapeHtml(company.legalRepresentative ?? "未采集")}</dd></div>
        <div><dt>联系电话</dt><dd>${escapeHtml(company.phones.join("、") || "未采集")}</dd></div>
        <div><dt>邮箱</dt><dd>${escapeHtml(emails || "未采集")}</dd></div>
        <div><dt>股东名称</dt><dd>${escapeHtml(shareholders || "未采集")}</dd></div>
        <div><dt>主要人员</dt><dd>${executives || "未采集"}</dd></div>
        <div class="full"><dt>注册地址</dt><dd>${escapeHtml(company.address ?? "未采集")}</dd></div>
        <div class="full"><dt>来源 URL</dt><dd><a href="${escapeHtml(company.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(company.sourceUrl)}</a></dd></div>
        <div class="full"><dt>采集时间</dt><dd>${escapeHtml(formatDateTime(company.capturedAt))}</dd></div>
      </dl>
      <div class="chip-row">${statusChip}${missingChips}${warningChips}</div>
    </article>
  `;
}

function renderEvidenceTable(evidence: EvidenceItem[]): string {
  if (evidence.length === 0) {
    return '<tr><td colspan="6" class="empty-cell">暂无证据</td></tr>';
  }

  return evidence
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(item.fieldLabel)}</td>
          <td>${escapeHtml(item.companyNames.join("、"))}</td>
          <td>${escapeHtml(item.matchedValue)}</td>
          <td>${escapeHtml(strengthLabel(item.strength))}</td>
          <td>${escapeHtml(riskLabel(item.riskLevel))}</td>
          <td>${escapeHtml(item.description)}</td>
        </tr>
      `,
    )
    .join("");
}

function renderRawTable(companies: CompanyCapture[]): string {
  if (companies.length === 0) {
    return '<tr><td colspan="9" class="empty-cell">暂无数据</td></tr>';
  }

  return companies
    .map(
      (company) => `
        <tr>
          <td>${escapeHtml(company.companyName)}</td>
          <td>${escapeHtml(company.status ?? "-")}</td>
          <td>${escapeHtml(company.legalRepresentative ?? "-")}</td>
          <td>${escapeHtml(company.phones.join("、") || "-")}</td>
          <td>${escapeHtml(getEmails(company).join("、") || "-")}</td>
          <td>${escapeHtml((company.shareholders ?? []).join("、") || "-")}</td>
          <td>${escapeHtml(
            company.executives
              .map((person) => `${person.name}${person.role ? `（${person.role}）` : ""}`)
              .join("、") || "-",
          )}</td>
          <td><a href="${escapeHtml(company.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(truncate(company.sourceUrl, 40))}</a></td>
          <td>${escapeHtml(formatDateTime(company.capturedAt))}</td>
        </tr>
      `,
    )
    .join("");
}

function renderWarnings(result: ComparisonResult): string {
  if (result.warnings.length === 0) {
    return "";
  }
  return result.warnings.map((warning) => `<span class="chip chip-warning">${escapeHtml(warning)}</span>`).join("");
}

function renderRiskBadge(riskLevel: RiskLevel): void {
  elements.riskBadge.textContent = riskLabel(riskLevel);
  elements.riskBadge.className = `risk-badge risk-${riskLevel}`;
}

async function copyConclusion(): Promise<void> {
  if (!currentRecord) {
    return;
  }

  try {
    await navigator.clipboard.writeText(buildCopyConclusionText(currentRecord.result));
    elements.status.textContent = "结论已复制到剪贴板";
  } catch (error) {
    elements.status.textContent = `复制失败：${error instanceof Error ? error.message : "未知错误"}`;
  }
}

async function exportExcel(): Promise<void> {
  if (!currentRecord) {
    return;
  }

  setBusy(true);
  try {
    const response = await sendMessage<ExportExcelResult>({
      type: "export.excel",
      recordId: currentRecord.id,
    });

    if (!response.ok) {
      throw new Error(response.error);
    }

    const link = document.createElement("a");
    link.href = response.data.dataUrl;
    link.download = response.data.filename;
    link.click();
    elements.status.textContent = `已导出：${response.data.filename}`;
  } catch (error) {
    elements.status.textContent = `导出失败：${error instanceof Error ? error.message : "未知错误"}`;
  } finally {
    setBusy(false);
  }
}

function setBusy(isBusy: boolean): void {
  elements.copyButton.disabled = isBusy || !currentRecord;
  elements.exportButton.disabled = isBusy || !currentRecord;
  elements.backButton.disabled = isBusy;
}

function closeDetailPage(): void {
  window.close();
}

function getRecordIdFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  return params.get("recordId");
}

function sendMessage<TResponse>(message: unknown): Promise<TResponse> {
  return chrome.runtime.sendMessage(message) as Promise<TResponse>;
}

function getElement<TElement extends HTMLElement>(id: string): TElement {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing element: ${id}`);
  }
  return element as TElement;
}

function riskLabel(riskLevel: RiskLevel): string {
  return (
    {
      high: "高风险",
      medium: "中风险",
      low: "低风险/待核实",
      none: "未发现明显关联",
    } satisfies Record<RiskLevel, string>
  )[riskLevel];
}

function strengthLabel(strength: EvidenceItem["strength"]): string {
  return {
    strong: "强命中",
    suspicious: "疑似命中",
    statusAttention: "高关注",
  }[strength];
}

function formatDateTime(timestamp: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(timestamp);
}

function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, maxLength)}…`;
}

function getEmails(company: CompanyCapture): string[] {
  return company.emails?.length ? company.emails : company.email ? [company.email] : [];
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[char];
  });
}
