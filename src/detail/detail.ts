import "./detail.css";
import { buildCopyConclusionText } from "../shared/conclusion";
import { buildExcelDownload } from "../shared/excelDownload";
import { formatModuleCoverage, isCoverageGap } from "../shared/coverage";
import { escapeHtml, formatDateTime, formatFieldLabel, formatPersonnelChange, formatPersonnelChanges, getEmails, truncate } from "../shared/format";
import { buildRelationGraph } from "../shared/graph";
import { RISK_LABELS, STRENGTH_LABELS } from "../shared/labels";
import { getCaptureSource, sourceLabel } from "../shared/cicpa";
import { buildPeopleRoster, rosterSearchText } from "../shared/roster";
import { evidenceAppliesToPair, isAuxiliaryFactKind, scoreEvidenceFacts } from "../shared/scoring";
import type {
  ComparisonResult,
  CompanyCapture,
  EvidenceItem,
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
  pairSummary: HTMLElement;
  companyList: HTMLElement;
  rosterTable: HTMLElement;
  rosterFilter: HTMLInputElement;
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
  pairSummary: getElement<HTMLElement>("pair-summary"),
  companyList: getElement<HTMLElement>("company-list"),
  rosterTable: getElement<HTMLElement>("roster-table"),
  rosterFilter: getElement<HTMLInputElement>("roster-filter"),
  evidenceTable: getElement<HTMLElement>("evidence-table"),
  rawTable: getElement<HTMLElement>("raw-table"),
  relationGraph: getElement<HTMLElement>("relation-graph"),
};

let currentRecord: HistoryRecord | null = null;

elements.backButton.addEventListener("click", closeDetailPage);
elements.copyButton.addEventListener("click", copyConclusion);
elements.exportButton.addEventListener("click", exportExcel);
elements.rosterFilter.addEventListener("input", () => {
  const query = elements.rosterFilter.value.trim().toLowerCase();
  for (const row of Array.from(elements.rosterTable.querySelectorAll<HTMLTableRowElement>("tr[data-roster-search]"))) {
    row.hidden = Boolean(query) && !(row.dataset.rosterSearch ?? "").includes(query);
  }
});

interface PrintStateWindow extends Window {
  __corporateAffiliationPrintState?: Map<HTMLDetailsElement, boolean>;
}
const printWindow = window as PrintStateWindow;
const printDetailsState = (printWindow.__corporateAffiliationPrintState ??= new Map());
window.addEventListener("beforeprint", () => {
  const allDetails = Array.from(document.querySelectorAll<HTMLDetailsElement>("details"));
  if (printDetailsState.size === 0) {
    for (const details of allDetails) {
      printDetailsState.set(details, details.open);
    }
  }
  for (const details of allDetails) {
    details.open = true;
  }
});
window.addEventListener("afterprint", () => {
  for (const [details, wasOpen] of printDetailsState) {
    details.open = wasOpen;
  }
  printDetailsState.clear();
});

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
  elements.recordCount.textContent = `涉及 ${result.companies.length} 家企业 · 采购日期未填写（采购时点待核实）`;
  renderRiskBadge(result.riskLevel);
  elements.summaryText.textContent = result.summary.includes("参与评分的独立去重事实")
    ? result.summary
    : `${result.summary}（摘要为记录生成时口径；参与评分独立事实与辅助/归并线索见下方企业对结论）`;
  elements.conclusionText.textContent = result.conclusion;
  elements.warnings.innerHTML = renderWarnings(result);
  elements.pairSummary.innerHTML = renderPairSummary(result);

  elements.copyButton.disabled = false;
  elements.exportButton.disabled = false;

  elements.companyList.innerHTML = result.companies.map(renderCompanyCard).join("");
  elements.rosterFilter.value = "";
  elements.rosterTable.innerHTML = renderPeopleRoster(result.companies);
  elements.evidenceTable.innerHTML = renderEvidenceTable(result.evidence);
  bindEvidenceReviewButtons();
  elements.rawTable.innerHTML = renderRawTable(result.companies);
  renderRelationGraph(result);
}

function renderPeopleRoster(companies: CompanyCapture[]): string {
  const rows = buildPeopleRoster(companies);
  if (rows.length === 0) {
    return '<tr><td colspan="8" class="empty-cell">暂无可列出的人员、股东或高管</td></tr>';
  }
  return rows
    .map((row) => {
      const search = rosterSearchText(row).replace(/"/g, "&quot;");
      return `<tr data-roster-search="${escapeHtml(search)}">
        <td><strong>${escapeHtml(row.name)}</strong></td>
        <td>${escapeHtml(row.companyName)}</td>
        <td>${escapeHtml(row.roles.join("；"))}</td>
        <td>${escapeHtml(row.ratioText || "-")}</td>
        <td>${escapeHtml(row.entityType)}</td>
        <td>${escapeHtml(row.scopeText)}</td>
        <td>${escapeHtml(row.sourceText)}</td>
        <td>${row.crossCompany ? '<span class="chip chip-warning">跨企业同名/同主体，核对纸质资料</span>' : "—"}</td>
      </tr>`;
    })
    .join("");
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
  const width = 980;
  const companyNodes = graph.nodes.filter((node) => node.type === "company");
  const otherNodes = graph.nodes.filter((node) => node.type !== "company");
  const height = Math.max(240, (Math.max(companyNodes.length, otherNodes.length) + 1) * 58);
  const positions = new Map<string, { x: number; y: number }>();
  companyNodes.forEach((node, index) => positions.set(node.id, { x: 230, y: 54 + index * 58 }));
  otherNodes.forEach((node, index) => positions.set(node.id, { x: 700, y: 54 + index * 58 }));
  const lines = graph.edges
    .map((edge) => {
      const from = positions.get(edge.source);
      const to = positions.get(edge.target);
      if (!from || !to) {
        return "";
      }
      const color = edge.strength === "strong" ? "#b42318" : edge.strength === "suspicious" ? "#b54708" : "#475467";
      const dash = edge.strength === "strong" ? "" : ' stroke-dasharray="5 4"';
      if (edge.source.startsWith("company:") && edge.target.startsWith("company:")) {
        return `<path d="M ${from.x} ${from.y} Q ${from.x + 90} ${(from.y + to.y) / 2} ${to.x} ${to.y}" fill="none" stroke="${color}" stroke-width="1.6"${dash}><title>${escapeHtml(edge.description)}</title></path>`;
      }
      const x1 = from.x + 10;
      const x2 = to.x - 10;
      return `<line x1="${x1}" y1="${from.y}" x2="${x2}" y2="${to.y}" stroke="${color}" stroke-width="1.6"${dash}><title>${escapeHtml(edge.description)}</title></line>`;
    })
    .join("");
  const nodeSvg = graph.nodes
    .map((node) => {
      const pos = positions.get(node.id);
      if (!pos) {
        return "";
      }
      const fill = node.type === "company" ? "#e8f1fb" : node.type === "person" ? "#fff3d6" : node.type === "address" ? "#e9f7ef" : "#f4eefe";
      const isCompany = node.type === "company";
      const textX = isCompany ? pos.x - 12 : pos.x + 12;
      const anchor = isCompany ? "end" : "start";
      return `<g><title>${escapeHtml(`${node.label}【${node.type}】`)}</title><circle cx="${pos.x}" cy="${pos.y}" r="9" fill="${fill}" stroke="#475467"/><text x="${textX}" y="${pos.y + 4}" text-anchor="${anchor}" font-size="12" fill="#172033">${escapeHtml(truncate(node.label, isCompany ? 26 : 30))}</text></g>`;
    })
    .join("");
  const uniqueFacts = Array.from(new Map(graph.edges.map((edge) => [edge.evidenceId, edge])).values());
  const edgeLabels = uniqueFacts
    .map((edge) => `<li>${escapeHtml(edge.label)}（${escapeHtml(edge.strength)}）：${escapeHtml(truncate(edge.description, 120))}</li>`)
    .join("");
  elements.relationGraph.innerHTML = `
    <p class="meta">线条 ${graph.edges.length} 条，对应去重后关联事实 ${uniqueFacts.length} 项；线条数量不等于证据数量。</p>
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

const PURCHASE_STATUS_LABELS: Record<string, string> = {
  valid: "采购日有效",
  possible: "可能有效（待核实）",
  sequential: "非同期/采购日未形成",
  current_only: "仅当前采集快照",
  unknown: "待核实",
};

function renderPairSummary(result: ComparisonResult): string {
  const pairs = result.pairAssessments ?? [];
  const rows = pairs
    .map((pair) => {
      const [firstId, secondId] = pair.companyIds;
      const pairEvidence = result.evidence.filter((item) => evidenceAppliesToPair(item, firstId, secondId));
      const scored = scoreEvidenceFacts(pairEvidence);
      const mainFacts = [...scored.strongFacts, ...scored.suspiciousFacts];
      const auxiliary = pairEvidence.filter((item) => isAuxiliaryFactKind(item.kind));
      const rawActiveFacts = pairEvidence.filter((item) => item.strength !== "statusAttention");
      const mergedCount = Math.max(
        0,
        rawActiveFacts.length - auxiliary.length - scored.strongFacts.length - scored.suspiciousFacts.length,
      );
      const excludedCount = result.evidence.filter(
        (item) =>
          item.reviewStatus === "excluded" &&
          item.companyIds.includes(firstId) &&
          item.companyIds.includes(secondId),
      ).length;
      const gaps = result.companies
        .filter((company) => pair.companyIds.includes(company.id))
        .flatMap((company) =>
          Object.entries(company.moduleStatus ?? {})
            .filter(([moduleName, status]) => isCoverageGap(status, moduleName))
            .map(([moduleName, status]) => `${company.shortName || company.companyName}·${formatModuleCoverage(moduleName, status)}`),
        );
      const evidenceText =
        mainFacts.length > 0
          ? mainFacts
              .slice(0, 3)
              .map((item) => truncate(`${item.fieldLabel}：${item.matchedValue || item.description}`, 46))
              .join("；")
          : auxiliary.length > 0
            ? "仅发现辅助线索，不构成明显关联"
            : gaps.length > 0
              ? "已采集范围内未发现可评分关联；存在采集缺口，不能排除关联"
              : "未发现已采集范围内线索";
      const extraParts: string[] = [];
      if (auxiliary.length > 0) extraParts.push(`辅助线索${auxiliary.length}`);
      if (mergedCount > 0) extraParts.push(`归并来源${mergedCount}`);
      if (excludedCount > 0) extraParts.push(`已排除${excludedCount}`);
      const coverageText =
        gaps.length > 0
          ? `${gaps.length}项采集缺口（详见下方企业卡采集覆盖明细）`
          : "关键模块已完整采集";
      const noteValues = Array.from(
        new Set(pairEvidence.map((item) => item.asOfPurchaseNote).filter((note): note is string => Boolean(note))),
      );
      const statusValues = Array.from(new Set(pairEvidence.map((item) => item.asOfPurchaseStatus).filter(Boolean)));
      const purchaseText =
        noteValues.length === 0
          ? "采购日期未填写（待核实）"
          : `${statusValues.map((status) => PURCHASE_STATUS_LABELS[status ?? ""] ?? status).join("、")}；${truncate(noteValues[0], 90)}`;
      return `
        <tr>
          <td>${escapeHtml(pair.companyNames.join(" ↔ "))}</td>
          <td>${escapeHtml(RISK_LABELS[pair.riskLevel])}</td>
          <td>强 ${scored.strongFacts.length} / 疑 ${scored.suspiciousFacts.length}</td>
          <td>${escapeHtml(evidenceText)}</td>
          <td>${escapeHtml(extraParts.join("；") || "—")}</td>
          <td title="${escapeHtml(gaps.join("；"))}">${escapeHtml(coverageText)}</td>
          <td>${escapeHtml(purchaseText)}</td>
        </tr>
      `;
    })
    .join("");
  const statusAttention = result.evidence.filter(
    (item) => item.strength === "statusAttention" && item.reviewStatus !== "excluded",
  );
  const statusHtml =
    statusAttention.length > 0
      ? `<div class="status-attention-list"><h3>企业状态高关注（独立提示，不参与关联评分）</h3><ul>${statusAttention
          .map((item) => `<li>${escapeHtml(item.fieldLabel)}：${escapeHtml(item.description)}</li>`)
          .join("")}</ul></div>`
      : "";
  return `
    <div class="table-wrap pair-table-wrap">
      <table class="pair-table">
        <thead>
          <tr>
            <th>企业对</th>
            <th>风险/优先级</th>
            <th>独立强/疑似事实</th>
            <th>可核查事实</th>
            <th>附加/归并线索</th>
            <th>采集覆盖</th>
            <th>采购时点</th>
          </tr>
        </thead>
        <tbody>${rows || '<tr><td colspan="7" class="empty-cell">暂无企业对评分</td></tr>'}</tbody>
      </table>
    </div>
    ${statusHtml}
  `;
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
  const uniqueWarnings = Array.from(new Set(company.warnings));
  const coverageWarnings = company.moduleStatus
    ? uniqueWarnings.filter((warning) => /采集不完整|存在采集缺口|未取得|模块.*加载/.test(warning))
    : [];
  const warningChips = uniqueWarnings
    .filter((warning) => !coverageWarnings.includes(warning))
    .map((warning) => `<span class="chip chip-warning">${escapeHtml(warning)}</span>`)
    .join("");
  const executives = company.executives
    .map((person) => `${escapeHtml(person.name)}${person.role ? `（${escapeHtml(person.role)}）` : ""}`)
    .join("、");
  const emails = getEmails(company).join("、");
  const shareholders = (company.shareholders ?? []).join("、");
  const source = getCaptureSource(company);
  const sourceSnapshots = Object.entries(company.sourceSnapshots ?? {}).map(([key]) => sourceLabel(key === "cicpa" ? "cicpa" : "riskbird"));
  const sourceText = sourceSnapshots.length > 1 ? sourceSnapshots.join(" + ") : sourceLabel(source);
  const conflictsHtml =
    (company.sourceConflicts ?? []).length > 0
      ? `<div class="source-conflict"><h4>双源字段冲突（需人工核实）</h4><ul>${company.sourceConflicts!
          .map(
            (item) =>
              `<li>${escapeHtml(item.label)}：${escapeHtml(sourceLabel(item.leftSource))}「${escapeHtml(item.leftValue)}」/ ${escapeHtml(sourceLabel(item.rightSource))}「${escapeHtml(item.rightValue)}」</li>`,
          )
          .join("")}</ul></div>`
      : "";

  return `
    <article class="company-card">
      <div class="company-head">
        <h3>${escapeHtml(company.companyName || "未命名企业")}</h3>
        <p class="meta">${escapeHtml(company.shortName)}</p>
      </div>
      <dl class="company-info">
        <div><dt>数据来源</dt><dd>${escapeHtml(sourceText)}</dd></div>
        <div><dt>统一社会信用代码</dt><dd>${escapeHtml(company.creditCode ?? "未采集")}</dd></div>
        <div><dt>法定代表人</dt><dd>${escapeHtml(company.legalRepresentative ?? "未采集")}</dd></div>
        <div><dt>成立日期</dt><dd>${escapeHtml(company.establishmentDate ?? "未采集")}</dd></div>
        <div><dt>联系电话</dt><dd>${escapeHtml(company.phones.join("、") || "未采集")}</dd></div>
        <div><dt>邮箱</dt><dd>${escapeHtml(emails || "未采集")}</dd></div>
        <div><dt>股东名称</dt><dd>${escapeHtml(shareholders || "未采集")}</dd></div>
        <div><dt>主要人员</dt><dd>${executives || "未采集"}</dd></div>
        <div><dt>官网</dt><dd>${escapeHtml(company.website ?? "未采集")}</dd></div>
        <div class="full"><dt>注册地址</dt><dd>${escapeHtml(company.address ?? "未采集")}</dd></div>
        <div class="full"><dt>来源 URL</dt><dd><a href="${escapeHtml(company.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(company.sourceUrl)}</a></dd></div>
        <div class="full"><dt>采集时间</dt><dd>${escapeHtml(formatDateTime(company.capturedAt))}</dd></div>
      </dl>
      ${conflictsHtml}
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
  const gapCount = entries.filter(([moduleName, status]) => isCoverageGap(status, moduleName)).length;
  return `
    <details class="personnel-changes coverage-status">
      <summary>采集覆盖状态：关键缺口 ${gapCount} 项 / 共 ${entries.length} 个模块${gapCount === 0 ? "（关键模块完整）" : ""}</summary>
      <ul>${entries
        .map(
          ([moduleName, status]) => {
            const isGap = isCoverageGap(status, moduleName);
            return `<li class="${isGap ? "chip-warning coverage-gap" : "coverage-ok"}">${escapeHtml(formatModuleCoverage(moduleName, status))}${
              status.note ? `（${escapeHtml(status.note)}）` : ""
            }</li>`;
          },
        )
        .join("")}</ul>
      <p class="meta">注：企业年报模块的“已采”仅表示年报链接覆盖，不代表已读取全部年度报告正文；主页已覆盖的电话/邮箱/地址/股东等不重复逐年采年报。</p>
    </details>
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
    return '<div class="empty-cell">暂无证据</div>';
  }

  return evidence
    .map((item) => {
      const status = item.reviewStatus ?? "unreviewed";
      const statusLabel = status === "excluded" ? "已排除" : status === "confirmed" ? "已确认" : "未核实";
      const actions =
        status === "excluded"
          ? `<button type="button" class="review-btn" data-review-evidence="${item.id}" data-review-status="unreviewed">恢复</button>`
          : `<button type="button" class="review-btn" data-review-evidence="${item.id}" data-review-status="confirmed">确认</button><button type="button" class="review-btn" data-review-evidence="${item.id}" data-review-status="excluded">排除</button>`;
      const sourceRefs = (item.sourceRefs ?? [])
        .map((ref) => {
          const parts: string[] = [];
          parts.push(`数据来源：${escapeHtml(sourceLabel(ref.source === "cicpa" ? "cicpa" : "riskbird"))}`);
          if (ref.module || ref.section) {
            parts.push(`模块：${escapeHtml(ref.module ?? ref.section)}`);
          }
          if (ref.url) {
            parts.push(
              `来源：<a href="${escapeHtml(ref.url)}" target="_blank" rel="noopener">${escapeHtml(truncate(ref.url, 90))}</a>`,
            );
          }
          if (ref.capturedAt) {
            parts.push(`采集时间：${escapeHtml(formatDateTime(ref.capturedAt))}`);
          }
          if (ref.announcementId) {
            parts.push(`公告ID：${escapeHtml(ref.announcementId)}`);
          }
          if (ref.historicalYear) {
            parts.push(`历史年份：${escapeHtml(String(ref.historicalYear))}`);
          }
          if (ref.rawText) {
            parts.push(`原始记录：${escapeHtml(truncate(ref.rawText, 300))}`);
          }
          return `<li>${parts.join("；")}</li>`;
        })
        .join("");
      const riskLabel =
        item.strength === "statusAttention"
          ? "高度关注（独立提示，不参与关联评分）"
          : RISK_LABELS[item.riskLevel];
      const timingLabel = PURCHASE_STATUS_LABELS[item.asOfPurchaseStatus ?? "unknown"] ?? "待核实";
      const timingText = item.asOfPurchaseNote
        ? `${timingLabel}（${item.asOfPurchaseNote}）`
        : `采购日期未填写（待核实）；当前展示为${timingLabel}，历史留存或当期快照不等同采购日有效`;
      return `
        <article class="evidence-card ${status === "excluded" ? "row-excluded" : ""}">
          <div class="evidence-head">
            <strong>${escapeHtml(item.fieldLabel)}</strong>
            <span class="chip">${escapeHtml(STRENGTH_LABELS[item.strength])}</span>
            <span class="chip">${escapeHtml(riskLabel)}</span>
            ${item.crossSourceVerified ? '<span class="chip">跨源印证（不重复加分）</span>' : ""}
            <span class="review-cell"><span>${escapeHtml(statusLabel)}</span>${actions}</span>
          </div>
          <p class="evidence-line"><strong>涉及企业：</strong>${escapeHtml(item.companyNames.join("、"))}</p>
          <p class="evidence-line"><strong>命中内容：</strong>${escapeHtml(item.matchedValue)}</p>
          <p class="evidence-description">${escapeHtml(item.description)}</p>
          <p class="meta">规则：${escapeHtml(item.ruleId ?? "—")}（版本 ${escapeHtml(item.ruleVersion ?? "2.0")}） · 证据可信度：${escapeHtml(item.evidenceConfidence ?? "—")} · 身份口径：${escapeHtml(item.identityStatus ?? "—")} · 关系类型：${escapeHtml(item.relationType ?? "—")}</p>
          <p class="meta">采购时点：${escapeHtml(timingText)} · 人工核查：${escapeHtml(statusLabel)}${item.exclusionReason ? `（${escapeHtml(item.exclusionReason)}）` : ""}</p>
          <p class="meta">原始文本：${escapeHtml(truncate(item.originalText ?? item.originalValues.join("；") ?? "", 320))}</p>
          ${
            sourceRefs
              ? `<details class="source-details" open><summary>来源与原始记录</summary><ul>${sourceRefs}</ul></details>`
              : ""
          }
        </article>
      `;
    })
    .join("");
}

function renderRawTable(companies: CompanyCapture[]): string {
  if (companies.length === 0) {
    return '<div class="empty-cell">暂无数据</div>';
  }

  return companies
    .map((company) => {
      const fields: Array<[string, string]> = [
        ["企业名称", escapeHtml(company.companyName)],
        ["统一社会信用代码", escapeHtml(company.creditCode ?? "未采集")],
        ["登记状态", escapeHtml(company.status ?? "-")],
        ["成立日期", escapeHtml(company.establishmentDate ?? "-")],
        ["注销/吊销/异常状态时间", escapeHtml(company.statusAttention?.date ?? "-")],
        ["法定代表人", escapeHtml(company.legalRepresentative ?? "-")],
        ["注册地址", escapeHtml(company.address ?? "-")],
        ["官网", escapeHtml(company.website ?? "-")],
        ["联系电话", escapeHtml(company.phones.join("、") || "-")],
        ["邮箱", escapeHtml(getEmails(company).join("、") || "-")],
        ["股东名称", escapeHtml((company.shareholders ?? []).join("、") || "-")],
        [
          "主要人员",
          escapeHtml(
            company.executives
              .map((person) => `${person.name}${person.role ? `（${person.role}）` : ""}`)
              .join("、") || "-",
          ),
        ],
        ["历史人员变更", escapeHtml(formatPersonnelChanges(company.personnelChanges) || "-")],
        [
          "保留变更记录",
          escapeHtml(
            (company.changeRecords ?? [])
              .map((item) => `${item.date} ${item.item}：${item.before || "-"} → ${item.after || "-"}`)
              .join("；") || "-",
          ),
        ],
        [
          "来源 URL",
          `<a href="${escapeHtml(company.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(truncate(company.sourceUrl, 80))}</a>`,
        ],
        ["采集时间", escapeHtml(formatDateTime(company.capturedAt))],
      ];
      return `
        <article class="raw-company">
          <h3>${escapeHtml(company.companyName)}</h3>
          <table class="raw-fields">
            <tbody>
              ${fields.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${value}</td></tr>`).join("")}
            </tbody>
          </table>
        </article>
      `;
    })
    .join("");
}

function renderWarnings(result: ComparisonResult): string {
  const unique = Array.from(new Set(result.warnings));
  if (unique.length === 0) {
    return "";
  }
  const coverage = unique.filter((warning) => /采集不完整|存在采集缺口|未取得|模块.*加载/.test(warning));
  const others = unique.filter((warning) => !coverage.includes(warning));
  const otherChips = others.map((warning) => `<span class="chip chip-warning">${escapeHtml(warning)}</span>`).join("");
  const coverageDetails =
    coverage.length > 0
      ? `<details class="warning-details"><summary class="chip chip-warning">采集缺口/加载提示 ${coverage.length} 项</summary><ul>${coverage
          .map((warning) => `<li>${escapeHtml(warning)}</li>`)
          .join("")}</ul></details>`
      : "";
  return otherChips + coverageDetails;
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
    const download = await buildExcelDownload(currentRecord.result, currentRecord.title, currentRecord.createdAt);

    const link = document.createElement("a");
    link.href = download.dataUrl;
    link.download = download.filename;
    link.click();
    elements.status.textContent = `已导出：${download.filename}`;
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
