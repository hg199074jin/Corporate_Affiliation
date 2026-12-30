import "./detail.css";
import { buildCopyConclusionText } from "../shared/conclusion";
import { formatModuleCoverage, isCoverageGap } from "../shared/coverage";
import { escapeHtml, formatDateTime, formatFieldLabel, formatPersonnelChange, formatPersonnelChanges, getEmails, truncate } from "../shared/format";
import { buildRelationGraph } from "../shared/graph";
import { RISK_LABELS, STRENGTH_LABELS } from "../shared/labels";
import type {
  ComparisonResult,
  CompanyCapture,
  EvidenceItem,
  ExportExcelResult,
  HistoryGetResult,
  HistoryRecord,
  ReviewSetResult,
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
  relationGraph: HTMLElement;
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
  relationGraph: getElement<HTMLElement>("relation-graph"),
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
  bindEvidenceReviewButtons();
  elements.rawTable.innerHTML = renderRawTable(result.companies);
  renderRelationGraph(result);
}

function bindEvidenceReviewButtons(): void {
  for (const button of elements.evidenceTable.querySelectorAll<HTMLButtonElement>("[data-review-evidence]")) {
    button.addEventListener("click", () => {
      const evidenceId = button.dataset.reviewEvidence;
      const status = button.dataset.reviewStatus as "unreviewed" | "confirmed" | "excluded" | undefined;
      if (evidenceId && status) {
        void setEvidenceReview(evidenceId, status);
      }
    });
  }
}

async function setEvidenceReview(evidenceId: string, status: "unreviewed" | "confirmed" | "excluded"): Promise<void> {
  if (!currentRecord) {
    return;
  }
  try {
    const response = await sendMessage<ReviewSetResult>({
      type: "review.set",
      recordId: currentRecord.id,
      evidenceId,
      status,
      reason: status === "excluded" ? "人工核实后排除" : undefined,
    });
    if (!response.ok) {
      throw new Error(response.error);
    }
    currentRecord = response.data.record;
    renderRecord(currentRecord);
    elements.status.textContent = status === "excluded" ? "已排除该证据并重算风险" : status === "confirmed" ? "已确认该证据" : "已恢复该证据";
  } catch (error) {
    elements.status.textContent = `核实状态更新失败：${error instanceof Error ? error.message : "未知错误"}`;
  }
}

function renderRelationGraph(result: ComparisonResult): void {
  const graph = buildRelationGraph(result);
  if (graph.edges.length === 0) {
    elements.relationGraph.innerHTML = '<p class="meta">当前没有可可视化的关联证据。</p>';
    return;
  }
  const width = 860;
  const companyNodes = graph.nodes.filter((node) => node.type === "company");
  const otherNodes = graph.nodes.filter((node) => node.type !== "company");
  const height = Math.max(220, (Math.max(companyNodes.length, otherNodes.length) + 1) * 52);
  const positions = new Map<string, { x: number; y: number }>();
  companyNodes.forEach((node, index) => positions.set(node.id, { x: 130, y: 50 + index * 52 }));
  otherNodes.forEach((node, index) => positions.set(node.id, { x: 640, y: 50 + index * 52 }));
  const lines = graph.edges
    .map((edge) => {
      const from = positions.get(edge.source);
      const to = positions.get(edge.target);
      if (!from || !to) {
        return "";
      }
      const color = edge.strength === "strong" ? "#b42318" : edge.strength === "suspicious" ? "#b54708" : "#475467";
      const dash = edge.strength === "strong" ? "" : ' stroke-dasharray="5 4"';
      return `<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="${color}" stroke-width="1.6"${dash}><title>${escapeHtml(edge.description)}</title></line>`;
    })
    .join("");
  const nodeSvg = graph.nodes
    .map((node) => {
      const pos = positions.get(node.id);
      if (!pos) {
        return "";
      }
      const fill = node.type === "company" ? "#e8f1fb" : node.type === "person" ? "#fff3d6" : node.type === "address" ? "#e9f7ef" : "#f4eefe";
      return `<g><title>${escapeHtml(`${node.label}【${node.type}】`)}</title><circle cx="${pos.x}" cy="${pos.y}" r="8" fill="${fill}" stroke="#475467"/><text x="${pos.x + 14}" y="${pos.y + 4}" font-size="12" fill="#172033">${escapeHtml(truncate(node.label, 24))}</text></g>`;
    })
    .join("");
  const edgeLabels = graph.edges
    .slice(0, 12)
    .map((edge) => `<li>${escapeHtml(edge.label)}（${escapeHtml(edge.strength)}）：${escapeHtml(truncate(edge.description, 120))}</li>`)
    .join("");
  elements.relationGraph.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="企业关联关系图谱" class="graph-svg">
      ${lines}${nodeSvg}
    </svg>
    <ul class="graph-legend">${edgeLabels}</ul>
  `;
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
      }${company.statusAttention && !company.status.includes(company.statusAttention.label) ? ` · ${escapeHtml(company.statusAttention.label)}` : ""}</span>`
    : "";
  const missingChips = company.missingFields
    .map((field) => `<span class="chip chip-warning">缺失 ${escapeHtml(formatFieldLabel(field))}</span>`)
    .join("");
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
        <div><dt>成立日期</dt><dd>${escapeHtml(company.establishmentDate ?? "未采集")}</dd></div>
        <div><dt>联系电话</dt><dd>${escapeHtml(company.phones.join("、") || "未采集")}</dd></div>
        <div><dt>邮箱</dt><dd>${escapeHtml(emails || "未采集")}</dd></div>
        <div><dt>股东名称</dt><dd>${escapeHtml(shareholders || "未采集")}</dd></div>
        <div><dt>主要人员</dt><dd>${executives || "未采集"}</dd></div>
        <div class="full"><dt>注册地址</dt><dd>${escapeHtml(company.address ?? "未采集")}</dd></div>
        <div class="full"><dt>来源 URL</dt><dd><a href="${escapeHtml(company.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(company.sourceUrl)}</a></dd></div>
        <div class="full"><dt>采集时间</dt><dd>${escapeHtml(formatDateTime(company.capturedAt))}</dd></div>
      </dl>
      ${renderCoverageStatus(company)}
      ${renderPersonnelChanges(company)}
      <div class="chip-row">${statusChip}${missingChips}${warningChips}</div>
    </article>
  `;
}

function renderCoverageStatus(company: CompanyCapture): string {
  const entries = Object.entries(company.moduleStatus ?? {});
  if (entries.length === 0) {
    return "";
  }
  return `
    <div class="personnel-changes coverage-status">
      <h4>采集覆盖状态</h4>
      <ul>${entries
        .map(
          ([moduleName, status]) =>
            `<li class="${isCoverageGap(status, moduleName) ? "chip-warning" : ""}">${escapeHtml(formatModuleCoverage(moduleName, status))}${
              status.note ? `（${escapeHtml(status.note)}）` : ""
            }</li>`,
        )
        .join("")}</ul>
    </div>
  `;
}

function renderPersonnelChanges(company: CompanyCapture): string {
  const records = company.personnelChanges ?? [];
  if (records.length === 0) {
    return "";
  }
  return `
    <div class="personnel-changes">
      <h4>历史人员变更（${records.length} 条）</h4>
      <ul>${records.map((record) => `<li>${escapeHtml(formatPersonnelChange(record))}</li>`).join("")}</ul>
    </div>
  `;
}

function renderEvidenceTable(evidence: EvidenceItem[]): string {
  if (evidence.length === 0) {
    return '<tr><td colspan="7" class="empty-cell">暂无证据</td></tr>';
  }

  return evidence
    .map((item) => {
      const status = item.reviewStatus ?? "unreviewed";
      const statusLabel = status === "excluded" ? "已排除" : status === "confirmed" ? "已确认" : "未核实";
      const actions =
        status === "excluded"
          ? `<button type="button" class="review-btn" data-review-evidence="${item.id}" data-review-status="unreviewed">恢复</button>`
          : `<button type="button" class="review-btn" data-review-evidence="${item.id}" data-review-status="confirmed">确认</button><button type="button" class="review-btn" data-review-evidence="${item.id}" data-review-status="excluded">排除</button>`;
      return `
        <tr class="${status === "excluded" ? "row-excluded" : ""}">
          <td>${escapeHtml(item.fieldLabel)}</td>
          <td>${escapeHtml(item.companyNames.join("、"))}</td>
          <td>${escapeHtml(item.matchedValue)}</td>
          <td>${escapeHtml(STRENGTH_LABELS[item.strength])}</td>
          <td>${escapeHtml(RISK_LABELS[item.riskLevel])}</td>
          <td>${escapeHtml(item.description)}</td>
          <td class="review-cell"><span>${statusLabel}</span>${actions}</td>
        </tr>
      `;
    })
    .join("");
}

function renderRawTable(companies: CompanyCapture[]): string {
  if (companies.length === 0) {
    return '<tr><td colspan="13" class="empty-cell">暂无数据</td></tr>';
  }

  return companies
    .map(
      (company) => `
        <tr>
          <td>${escapeHtml(company.companyName)}</td>
          <td>${escapeHtml(company.status ?? "-")}</td>
          <td>${escapeHtml(company.establishmentDate ?? "-")}</td>
          <td>${escapeHtml(company.statusAttention?.date ?? "-")}</td>
          <td>${escapeHtml(company.legalRepresentative ?? "-")}</td>
          <td>${escapeHtml(company.address ?? "-")}</td>
          <td>${escapeHtml(company.phones.join("、") || "-")}</td>
          <td>${escapeHtml(getEmails(company).join("、") || "-")}</td>
          <td>${escapeHtml((company.shareholders ?? []).join("、") || "-")}</td>
          <td>${escapeHtml(
            company.executives
              .map((person) => `${person.name}${person.role ? `（${person.role}）` : ""}`)
              .join("、") || "-",
          )}</td>
          <td>${escapeHtml(formatPersonnelChanges(company.personnelChanges) || "-")}</td>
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
  elements.riskBadge.textContent = RISK_LABELS[riskLevel];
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
