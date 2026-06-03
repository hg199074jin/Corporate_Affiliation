import "./sidepanel.css";
import { buildCopyConclusionText } from "../shared/conclusion";
import type {
  CapturesClearResult,
  CapturesListResult,
  CaptureCurrentPageResult,
  CaptureUpdateResult,
  CompanyCapture,
  ComparisonGenerateResult,
  ComparisonResult,
  DetailOpenResult,
  EvidenceItem,
  ExportExcelResult,
  HistoryListResult,
  HistoryRecord,
  RiskLevel,
} from "../shared/types";

interface SidePanelViewState {
  captures: CompanyCapture[];
  latestResult: ComparisonResult | null;
  history: HistoryRecord[];
  latestRecordId: string | null;
}

const state: SidePanelViewState = {
  captures: [],
  latestResult: null,
  history: [],
  latestRecordId: null,
};

const elements = {
  statusText: getElement<HTMLParagraphElement>("status-text"),
  riskBadge: getElement<HTMLSpanElement>("risk-badge"),
  captureCurrent: getElement<HTMLButtonElement>("capture-current"),
  generateComparison: getElement<HTMLButtonElement>("generate-comparison"),
  clearCaptures: getElement<HTMLButtonElement>("clear-captures"),
  limitNotice: getElement<HTMLElement>("limit-notice"),
  captureCount: getElement<HTMLSpanElement>("capture-count"),
  captureList: getElement<HTMLDivElement>("capture-list"),
  resultTime: getElement<HTMLSpanElement>("result-time"),
  resultSummary: getElement<HTMLElement>("result-summary"),
  evidenceCount: getElement<HTMLSpanElement>("evidence-count"),
  evidenceTable: getElement<HTMLTableSectionElement>("evidence-table"),
  historyList: getElement<HTMLDivElement>("history-list"),
  openDetail: getElement<HTMLButtonElement>("open-detail"),
  copyConclusion: getElement<HTMLButtonElement>("copy-conclusion"),
  exportExcel: getElement<HTMLButtonElement>("export-excel"),
  editDialog: getElement<HTMLDialogElement>("edit-dialog"),
  editCompanyId: getElement<HTMLInputElement>("edit-company-id"),
  editCompanyName: getElement<HTMLInputElement>("edit-company-name"),
  editStatus: getElement<HTMLInputElement>("edit-status"),
  editStatusDate: getElement<HTMLInputElement>("edit-status-date"),
  editLegalRepresentative: getElement<HTMLInputElement>("edit-legal-representative"),
  editAddress: getElement<HTMLTextAreaElement>("edit-address"),
  editPhones: getElement<HTMLInputElement>("edit-phones"),
  editEmail: getElement<HTMLInputElement>("edit-email"),
  editShareholders: getElement<HTMLInputElement>("edit-shareholders"),
  editExecutives: getElement<HTMLInputElement>("edit-executives"),
  saveEdit: getElement<HTMLButtonElement>("save-edit"),
};

elements.captureCurrent.addEventListener("click", () => runAction("正在采集，等待页面动态模块加载", captureCurrentCompany));
elements.generateComparison.addEventListener("click", () => runAction("正在生成比对结果", generateComparison));
elements.clearCaptures.addEventListener("click", () => runAction("正在清空采集列表", clearCaptures));
elements.openDetail.addEventListener("click", () => runAction("正在打开明细页", openLatestDetail));
elements.copyConclusion.addEventListener("click", () => runAction("正在复制结论", copyConclusion));
elements.exportExcel.addEventListener("click", () => runAction("正在导出 Excel", exportExcel));
elements.saveEdit.addEventListener("click", saveEditedCapture);

void bootstrap();

async function bootstrap(): Promise<void> {
  await refreshState();
  render();
}

async function refreshState(): Promise<void> {
  const [captureResponse, historyResponse] = await Promise.all([
    sendMessage<CapturesListResult>({ type: "captures.list" }),
    sendMessage<HistoryListResult>({ type: "history.list" }),
  ]);

  if (captureResponse.ok) {
    state.captures = captureResponse.data.captures;
  }

  if (historyResponse.ok) {
    state.history = historyResponse.data.records;
    if (state.captures.length === 0) {
      state.latestResult = null;
      state.latestRecordId = null;
    } else {
      state.latestRecordId = state.history[0]?.id ?? state.latestRecordId;
      state.latestResult = state.history[0]?.result ?? state.latestResult;
    }
  }
}

async function captureCurrentCompany(): Promise<void> {
  const response = await sendMessage<CaptureCurrentPageResult>({ type: "capture.currentPage.request" });
  if (!response.ok) {
    throw new Error(response.error);
  }

  await refreshState();
}

async function clearCaptures(): Promise<void> {
  const response = await sendMessage<CapturesClearResult>({ type: "captures.clear" });
  if (!response.ok) {
    throw new Error(response.error);
  }

  state.captures = response.data.captures;
  await refreshState();
}

async function generateComparison(): Promise<void> {
  const response = await sendMessage<ComparisonGenerateResult>({ type: "comparison.generate" });
  if (!response.ok) {
    throw new Error(response.error);
  }

  state.latestResult = response.data.result;
  state.latestRecordId = response.data.record.id;
  await refreshState();
}

async function openLatestDetail(): Promise<void> {
  if (!state.latestRecordId) {
    throw new Error("请先生成比对结果");
  }

  const response = await sendMessage<DetailOpenResult>({ type: "detail.open", recordId: state.latestRecordId });
  if (!response.ok) {
    throw new Error(response.error);
  }
}

async function copyConclusion(): Promise<void> {
  if (!state.latestResult) {
    throw new Error("请先生成比对结果");
  }

  await navigator.clipboard.writeText(buildCopyConclusionText(state.latestResult));
  setStatus("结论已复制");
}

async function exportExcel(): Promise<void> {
  if (!state.latestRecordId) {
    throw new Error("请先生成比对结果");
  }

  const response = await sendMessage<ExportExcelResult>({ type: "export.excel", recordId: state.latestRecordId });
  if (!response.ok) {
    throw new Error(response.error);
  }

  const link = document.createElement("a");
  link.href = response.data.dataUrl;
  link.download = response.data.filename;
  link.click();
}

function render(): void {
  elements.captureCount.textContent = `${state.captures.length} 家`;
  elements.generateComparison.disabled = state.captures.length < 2;
  elements.clearCaptures.disabled = state.captures.length === 0;
  elements.openDetail.disabled = !state.latestRecordId;
  elements.copyConclusion.disabled = !state.latestResult;
  elements.exportExcel.disabled = !state.latestRecordId;

  renderRiskBadge(state.latestResult?.riskLevel ?? "none");
  renderLimitNotice();
  renderCaptures();
  renderResult();
  renderEvidence();
  renderHistory();
  setStatus(state.captures.length > 0 ? `已采集 ${state.captures.length} 家企业` : "等待采集企业");
}

function renderCaptures(): void {
  if (state.captures.length === 0) {
    elements.captureList.innerHTML = '<div class="empty-list">暂无采集企业</div>';
    return;
  }

  elements.captureList.innerHTML = state.captures
    .map((capture) => {
      const chips = [
        capture.status ? `<span class="chip">${escapeHtml(capture.status)}</span>` : "",
        ...capture.missingFields.map((field) => `<span class="chip chip-warning">缺失 ${field}</span>`),
        ...capture.warnings.map((warning) => `<span class="chip chip-warning">${escapeHtml(warning)}</span>`),
      ].join("");

      return `
        <article class="company-card">
          <div class="company-head">
            <div class="company-name">
              <h3>${escapeHtml(capture.companyName || "未命名企业")}</h3>
              <p class="meta">法人：${escapeHtml(capture.legalRepresentative ?? "-")} / 电话：${escapeHtml(capture.phones.join("、") || "-")}</p>
              <p class="meta">邮箱：${escapeHtml(getEmails(capture).join("、") || "-")} / 股东：${escapeHtml((capture.shareholders ?? []).join("、") || "-")}</p>
              <p class="meta">高级职员：${escapeHtml(formatExecutives(capture.executives) || "-")}</p>
            </div>
            <button class="icon-button" type="button" data-edit="${escapeHtml(capture.id)}">校正</button>
          </div>
          <p class="meta">${escapeHtml(capture.address ?? "地址未采集")}</p>
          <div class="chip-row">${chips}</div>
        </article>
      `;
    })
    .join("");

  for (const button of elements.captureList.querySelectorAll<HTMLButtonElement>("[data-edit]")) {
    button.addEventListener("click", () => openEditDialog(button.dataset.edit ?? ""));
  }
}

function renderResult(): void {
  if (!state.latestResult) {
    elements.resultTime.textContent = "暂无";
    elements.resultSummary.className = "result-summary empty";
    elements.resultSummary.textContent = "采集至少两家企业后生成比对结果。";
    return;
  }

  elements.resultTime.textContent = formatTime(state.latestResult.comparedAt);
  elements.resultSummary.className = "result-summary";
  elements.resultSummary.innerHTML = `
    <strong>${escapeHtml(riskLabel(state.latestResult.riskLevel))}</strong>
    <p>${escapeHtml(state.latestResult.summary)}</p>
    <p class="hint">${escapeHtml(state.latestResult.conclusion)}</p>
  `;
}

function renderEvidence(): void {
  const evidence = state.latestResult?.evidence.slice(0, 8) ?? [];
  elements.evidenceCount.textContent = `${state.latestResult?.evidence.length ?? 0} 条`;

  if (evidence.length === 0) {
    elements.evidenceTable.innerHTML = '<tr><td colspan="4" class="empty-cell">暂无证据</td></tr>';
    return;
  }

  elements.evidenceTable.innerHTML = evidence.map(renderEvidenceRow).join("");
}

function renderEvidenceRow(item: EvidenceItem): string {
  return `
    <tr>
      <td>${escapeHtml(item.fieldLabel)}</td>
      <td>${escapeHtml(item.companyNames.join("、"))}</td>
      <td>${escapeHtml(item.matchedValue)}</td>
      <td>${escapeHtml(strengthLabel(item.strength))}</td>
    </tr>
  `;
}

function renderHistory(): void {
  if (state.history.length === 0) {
    elements.historyList.innerHTML = '<div class="empty-list">暂无历史记录</div>';
    return;
  }

  elements.historyList.innerHTML = state.history
    .slice(0, 5)
    .map(
      (record) => `
        <article class="history-item">
          <div class="history-head">
            <div class="history-title">
              <h3>${escapeHtml(record.title)}</h3>
              <p class="meta">${formatTime(record.createdAt)} / ${escapeHtml(riskLabel(record.result.riskLevel))}</p>
            </div>
            <button class="icon-button" type="button" data-open-record="${escapeHtml(record.id)}">打开</button>
          </div>
        </article>
      `,
    )
    .join("");

  for (const button of elements.historyList.querySelectorAll<HTMLButtonElement>("[data-open-record]")) {
    button.addEventListener("click", () => {
      state.latestRecordId = button.dataset.openRecord ?? state.latestRecordId;
      void runAction("正在打开明细页", openLatestDetail);
    });
  }
}

function renderRiskBadge(riskLevel: RiskLevel): void {
  elements.riskBadge.textContent = riskLabel(riskLevel);
  elements.riskBadge.className = `risk-badge risk-${riskLevel}`;
}

function renderLimitNotice(): void {
  const visible = state.captures.length > 10;
  elements.limitNotice.classList.toggle("hidden", !visible);
  elements.limitNotice.textContent = visible ? "已采集企业较多，建议分批比对以便复核；当前仍可继续生成结果。" : "";
}

function openEditDialog(id: string): void {
  const capture = state.captures.find((item) => item.id === id);
  if (!capture) {
    return;
  }

  elements.editCompanyId.value = capture.id;
  elements.editCompanyName.value = capture.companyName;
  elements.editStatus.value = capture.status ?? "";
  elements.editStatusDate.value = capture.statusAttention?.date ?? capture.abnormalDate ?? "";
  elements.editLegalRepresentative.value = capture.legalRepresentative ?? "";
  elements.editAddress.value = capture.address ?? "";
  elements.editPhones.value = capture.phones.join("、");
  elements.editEmail.value = getEmails(capture).join("、");
  elements.editShareholders.value = (capture.shareholders ?? []).join("、");
  elements.editExecutives.value = formatExecutives(capture.executives);
  elements.editDialog.showModal();
}

async function saveEditedCapture(): Promise<void> {
  const id = elements.editCompanyId.value;
  const current = state.captures.find((capture) => capture.id === id);
  if (!current) {
    elements.editDialog.close();
    return;
  }

  const emails = splitList(elements.editEmail.value);
  const status = emptyToNull(elements.editStatus.value);
  const statusDate = emptyToNull(elements.editStatusDate.value);
  const statusAttention = buildEditedStatusAttention(status, statusDate, current.statusAttention);
  const updated: CompanyCapture = {
    ...current,
    companyName: elements.editCompanyName.value.trim() || current.companyName,
    status,
    abnormalDate: statusAttention?.kind === "abnormal" ? statusAttention.date : null,
    statusAttention,
    legalRepresentative: emptyToNull(elements.editLegalRepresentative.value),
    address: emptyToNull(elements.editAddress.value),
    phones: splitList(elements.editPhones.value),
    email: emails[0] ?? null,
    emails,
    shareholders: splitList(elements.editShareholders.value),
    executives: parseExecutives(elements.editExecutives.value),
    missingFields: [],
    warnings: [],
  };

  const response = await sendMessage<CaptureUpdateResult>({ type: "capture.update", capture: updated });
  if (!response.ok) {
    throw new Error(response.error);
  }

  elements.editDialog.close();
  await refreshState();
  render();
}

async function runAction(label: string, action: () => Promise<void>): Promise<void> {
  setStatus(label);
  setBusy(true);
  try {
    await action();
    render();
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "操作失败");
  } finally {
    setBusy(false);
  }
}

function setBusy(isBusy: boolean): void {
  elements.captureCurrent.disabled = isBusy;
  elements.generateComparison.disabled = isBusy || state.captures.length < 2;
  elements.clearCaptures.disabled = isBusy || state.captures.length === 0;
  elements.openDetail.disabled = isBusy || !state.latestRecordId;
  elements.copyConclusion.disabled = isBusy || !state.latestResult;
  elements.exportExcel.disabled = isBusy || !state.latestRecordId;
}

function setStatus(text: string): void {
  elements.statusText.textContent = text;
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

function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

function emptyToNull(value: string): string | null {
  const normalized = value.trim();
  return normalized ? normalized : null;
}

function splitList(value: string): string[] {
  return value.split(/[、,，;；\s]+/).map((item) => item.trim()).filter(Boolean);
}

function getEmails(capture: CompanyCapture): string[] {
  return capture.emails?.length ? capture.emails : capture.email ? [capture.email] : [];
}

function formatExecutives(executives: CompanyCapture["executives"]): string {
  return executives.map((person) => `${person.name}${person.role ? `（${person.role}）` : ""}`).join("、");
}

function parseExecutives(value: string): CompanyCapture["executives"] {
  return splitList(value).map((item) => {
    const matched = item.match(/^(.+?)[（(](.+)[）)]$/);
    if (!matched) {
      return { name: item, role: null };
    }

    return { name: matched[1].trim(), role: matched[2].trim() || null };
  });
}

function buildEditedStatusAttention(
  status: string | null,
  date: string | null,
  current: CompanyCapture["statusAttention"],
): CompanyCapture["statusAttention"] {
  const kindMap = [
    ["cancellation", "注销"],
    ["revocation", "吊销"],
    ["other", "撤销"],
    ["abnormal", "经营异常"],
    ["moveOut", "迁出"],
  ] as const;
  const matched = kindMap.find(([, label]) => status?.includes(label));
  if (!matched) {
    return null;
  }

  return {
    kind: matched[0],
    date,
    label: matched[1],
    rawText: current?.rawText ?? [status, date].filter(Boolean).join(" "),
  };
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
