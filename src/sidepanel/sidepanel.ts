import "./sidepanel.css";
import { buildCopyConclusionText } from "../shared/conclusion";
import { buildExcelDownload } from "../shared/excelDownload";
import { getCaptureSource, sourceLabel } from "../shared/cicpa";
import { formatModuleCoverage, isCoverageGap } from "../shared/coverage";
import { emptyToNull, escapeHtml, formatFieldLabel, formatTime, getEmails, splitList } from "../shared/format";
import { findStatusAttentionMatch, RISK_LABELS, STRENGTH_LABELS } from "../shared/labels";
import { makeCompanyShortName } from "../shared/normalize";
import {
  addRecordAsBatch,
  analyzeProject,
  createEmptyProject,
  importProjectJson,
  type AuditProject,
} from "../shared/projects";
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
  HistoryRecord,
  ProjectsListResult,
  ProjectSaveResult,
  RiskLevel,
} from "../shared/types";

interface SidePanelViewState {
  captures: CompanyCapture[];
  latestResult: ComparisonResult | null;
  history: HistoryRecord[];
  projects: AuditProject[];
}

const state: SidePanelViewState = {
  captures: [],
  latestResult: null,
  history: [],
  projects: [],
};

let currentProject: AuditProject | null = null;
let selectedBatchId = "";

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
  editEstablishmentDate: getElement<HTMLInputElement>("edit-establishment-date"),
  editStatus: getElement<HTMLInputElement>("edit-status"),
  editStatusDate: getElement<HTMLInputElement>("edit-status-date"),
  editLegalRepresentative: getElement<HTMLInputElement>("edit-legal-representative"),
  editAddress: getElement<HTMLTextAreaElement>("edit-address"),
  editPhones: getElement<HTMLInputElement>("edit-phones"),
  editEmail: getElement<HTMLInputElement>("edit-email"),
  editShareholders: getElement<HTMLInputElement>("edit-shareholders"),
  editExecutives: getElement<HTMLInputElement>("edit-executives"),
  editChangeSummary: getElement<HTMLParagraphElement>("edit-change-summary"),
  editChangeList: getElement<HTMLUListElement>("edit-change-list"),
  saveEdit: getElement<HTMLButtonElement>("save-edit"),
  projectCount: getElement<HTMLSpanElement>("project-count"),
  projectName: getElement<HTMLInputElement>("project-name"),
  auditedEntity: getElement<HTMLInputElement>("audited-entity"),
  auditYear: getElement<HTMLInputElement>("audit-year"),
  procurementMatter: getElement<HTMLInputElement>("procurement-matter"),
  procurementDate: getElement<HTMLInputElement>("procurement-date"),
  projectSaveBatch: getElement<HTMLButtonElement>("project-save-batch"),
  projectExport: getElement<HTMLButtonElement>("project-export"),
  projectImport: getElement<HTMLInputElement>("project-import"),
  projectSelect: getElement<HTMLSelectElement>("project-select"),
  projectBatchTarget: getElement<HTMLSelectElement>("project-batch-target"),
  projectAnalysis: getElement<HTMLDivElement>("project-analysis"),
};

elements.captureCurrent.addEventListener("click", () => runAction("正在采集，等待页面动态模块加载", captureCurrentCompany));
elements.generateComparison.addEventListener("click", () => runAction("正在生成比对结果", generateComparison));
elements.clearCaptures.addEventListener("click", () => runAction("正在清空采集列表", clearCaptures));
elements.openDetail.addEventListener("click", () => runAction("正在打开明细页", openLatestDetail));
elements.copyConclusion.addEventListener("click", () => runAction("正在复制结论", copyConclusion));
elements.exportExcel.addEventListener("click", () => runAction("正在导出 Excel", exportExcel));
elements.saveEdit.addEventListener("click", () => {
  void runAction("正在保存校正", saveEditedCapture);
});
elements.projectSaveBatch.addEventListener("click", () => {
  void runAction("正在保存项目与批次", saveProjectBatch);
});
elements.projectExport.addEventListener("click", () => {
  void runAction("正在导出项目 JSON", exportProjectJson);
});
elements.projectImport.addEventListener("change", () => {
  void runAction("正在导入项目 JSON", importProjectFile);
});
elements.projectSelect.addEventListener("change", () => {
  currentProject = state.projects.find((project) => project.id === elements.projectSelect.value) ?? null;
  selectedBatchId = "";
  fillProjectForm(currentProject);
  renderProjectPanel();
});
elements.projectBatchTarget.addEventListener("change", () => {
  selectedBatchId = elements.projectBatchTarget.value;
});

void bootstrap();

async function bootstrap(): Promise<void> {
  try {
    await refreshState();
    render();
    setStatus(state.captures.length > 0 ? `已采集 ${state.captures.length} 家企业` : "等待采集企业");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "读取状态失败");
  }
}

async function refreshState(): Promise<void> {
  const [response, projectsResponse] = await Promise.all([
    sendMessage<CapturesListResult>({ type: "captures.list" }),
    sendMessage<ProjectsListResult>({ type: "projects.list" }),
  ]);
  if (!response.ok) {
    throw new Error(response.error);
  }

  state.captures = response.data.captures;
  state.latestResult = response.data.latestResult;
  state.history = response.data.history;
  if (projectsResponse.ok) {
    state.projects = projectsResponse.data.projects ?? [];
  }
}

async function captureCurrentCompany(): Promise<void> {
  const response = await sendMessage<CaptureCurrentPageResult>({ type: "capture.currentPage.request" });
  if (!response.ok) {
    throw new Error(response.error);
  }

  await refreshState();
  setStatus(`已采集 ${state.captures.length} 家企业`);
}

async function clearCaptures(): Promise<void> {
  const response = await sendMessage<CapturesClearResult>({ type: "captures.clear" });
  if (!response.ok) {
    throw new Error(response.error);
  }

  await refreshState();
  setStatus("已清空采集列表");
}

async function generateComparison(): Promise<void> {
  const response = await sendMessage<ComparisonGenerateResult>({ type: "comparison.generate" });
  if (!response.ok) {
    throw new Error(response.error);
  }

  await refreshState();
  setStatus("比对结果已更新");
}

async function openLatestDetail(): Promise<void> {
  const record = getLatestRecord();
  if (!record) {
    throw new Error("请先生成比对结果");
  }

  await openRecordDetail(record.id);
}

async function openRecordDetail(recordId: string): Promise<void> {
  const response = await sendMessage<DetailOpenResult>({ type: "detail.open", recordId });
  if (!response.ok) {
    throw new Error(response.error);
  }
  setStatus("已打开明细页");
}

async function copyConclusion(): Promise<void> {
  const result = state.latestResult;
  if (!result) {
    throw new Error("请先生成比对结果");
  }

  await navigator.clipboard.writeText(buildCopyConclusionText(result));
  setStatus("结论已复制");
}

async function exportExcel(): Promise<void> {
  const record = getLatestRecord();
  if (!record) {
    throw new Error("请先生成比对结果");
  }

  const download = await buildExcelDownload(record.result, record.title, record.createdAt);

  const link = document.createElement("a");
  link.href = download.dataUrl;
  link.download = download.filename;
  link.click();
  setStatus(`已导出：${download.filename}`);
}

function render(): void {
  const latestResult = state.latestResult;
  const latestRecord = getLatestRecord();

  elements.captureCount.textContent = `${state.captures.length} 家`;
  elements.generateComparison.disabled = state.captures.length < 2;
  elements.clearCaptures.disabled = state.captures.length === 0;
  elements.openDetail.disabled = !latestRecord;
  elements.copyConclusion.disabled = !latestResult;
  elements.exportExcel.disabled = !latestRecord;

  renderRiskBadge(latestResult?.riskLevel ?? null);
  renderLimitNotice();
  renderCaptures();
  renderResult(latestResult);
  renderEvidence(latestResult);
  renderHistory();
  renderProjectPanel();
}

function getLatestRecord(): HistoryRecord | undefined {
  if (!state.latestResult) {
    return undefined;
  }

  return state.history.find((record) => record.result.id === state.latestResult?.id);
}

function renderCaptures(): void {
  if (state.captures.length === 0) {
    elements.captureList.innerHTML = '<div class="empty-list">暂无采集企业</div>';
    return;
  }

  elements.captureList.innerHTML = state.captures
    .map((capture) => {
      const statusText = capture.status
        ? `${capture.status}${capture.statusAttention?.date ? `（${capture.statusAttention.date}）` : ""}`
        : "";
      const attentionText =
        capture.statusAttention && !statusText.includes(capture.statusAttention.label)
          ? capture.statusAttention.label
          : "";
      const emailText = getEmails(capture).join("、") || (capture.emptyFields?.includes("email") ? "暂无" : "-");
      const executivesText =
        formatExecutives(capture.executives) || (capture.emptyFields?.includes("executives") ? "暂无" : "-");
      const changeCount = (capture.changeRecords ?? []).length || (capture.personnelChanges ?? []).length;
      const personnelChangeCount = (capture.personnelChanges ?? []).length;
      const coverageEntries = Object.entries(capture.moduleStatus ?? {}).filter(([moduleName, status]) =>
        isCoverageGap(status, moduleName),
      );
      const coverageHtml =
        coverageEntries.length > 0
          ? `<p class="meta">采集覆盖：${coverageEntries
              .map(([moduleName, status]) => escapeHtml(formatModuleCoverage(moduleName, status)))
              .join("；")}</p>`
          : "";
      const chips = [
        `<span class="chip">数据源：${escapeHtml(sourceLabel(getCaptureSource(capture)))}</span>`,
        statusText ? `<span class="chip">${escapeHtml(statusText)}</span>` : "",
        attentionText ? `<span class="chip chip-warning">${escapeHtml(attentionText)}</span>` : "",
        ...capture.missingFields.map((field) => `<span class="chip chip-warning">缺失 ${escapeHtml(formatFieldLabel(field))}</span>`),
        ...capture.warnings.map((warning) => `<span class="chip chip-warning">${escapeHtml(warning)}</span>`),
      ].join("");

      return `
        <article class="company-card">
          <div class="company-head">
            <div class="company-name">
              <h3>${escapeHtml(capture.companyName || "未命名企业")}</h3>
              <p class="meta">法人：${escapeHtml(capture.legalRepresentative ?? "-")} / 电话：${escapeHtml(capture.phones.join("、") || "-")}</p>
              <p class="meta">成立日期：${escapeHtml(capture.establishmentDate ?? "-")}</p>
              <p class="meta">邮箱：${escapeHtml(emailText)} / 股东：${escapeHtml((capture.shareholders ?? []).join("、") || "-")}</p>
              <p class="meta">高级职员：${escapeHtml(executivesText)}</p>
              ${changeCount > 0 ? `<p class="meta">历史变更：${changeCount} 条（人员任职 ${personnelChangeCount} 条）</p>` : ""}
              ${coverageHtml}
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

function renderResult(latestResult: ComparisonResult | null): void {
  if (!latestResult) {
    elements.resultTime.textContent = "暂无";
    elements.resultSummary.className = "result-summary empty";
    elements.resultSummary.textContent = "采集至少两家企业后生成比对结果。";
    return;
  }

  elements.resultTime.textContent = formatTime(latestResult.comparedAt);
  elements.resultSummary.className = "result-summary";
  elements.resultSummary.innerHTML = `
    <strong>${escapeHtml(RISK_LABELS[latestResult.riskLevel])}</strong>
    <p>${escapeHtml(latestResult.summary)}</p>
    <p class="hint">${escapeHtml(latestResult.conclusion)}</p>
  `;
}

function renderEvidence(latestResult: ComparisonResult | null): void {
  const evidence = latestResult?.evidence.slice(0, 8) ?? [];
  elements.evidenceCount.textContent = `${latestResult?.evidence.length ?? 0} 条`;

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
      <td>${escapeHtml(STRENGTH_LABELS[item.strength])}</td>
    </tr>
  `;
}

function renderHistory(): void {
  if (state.history.length === 0) {
    elements.historyList.innerHTML = '<div class="empty-list">暂无历史记录</div>';
    return;
  }

  elements.historyList.innerHTML = state.history
    .slice(0, 20)
    .map(
      (record) => `
        <article class="history-item">
          <div class="history-head">
            <div class="history-title">
              <h3>${escapeHtml(record.title)}</h3>
              <p class="meta">${formatTime(record.createdAt)} / ${escapeHtml(RISK_LABELS[record.result.riskLevel])}</p>
            </div>
            <button class="icon-button" type="button" data-open-record="${escapeHtml(record.id)}">打开</button>
          </div>
        </article>
      `,
    )
    .join("");

  for (const button of elements.historyList.querySelectorAll<HTMLButtonElement>("[data-open-record]")) {
    button.addEventListener("click", () => {
      const recordId = button.dataset.openRecord;
      if (!recordId) {
        return;
      }
      void runAction("正在打开明细页", () => openRecordDetail(recordId));
    });
  }
}

function renderRiskBadge(riskLevel: RiskLevel | null): void {
  elements.riskBadge.textContent = riskLevel ? RISK_LABELS[riskLevel] : "未生成";
  elements.riskBadge.className = riskLevel ? `risk-badge risk-${riskLevel}` : "risk-badge risk-none";
}

function renderLimitNotice(): void {
  const count = state.captures.length;
  elements.limitNotice.classList.toggle("hidden", count < 3);
  if (count > 10) {
    elements.limitNotice.textContent = "已采集企业较多，建议分批比对以便复核；当前仍可继续生成结果。";
  } else if (count >= 3) {
    elements.limitNotice.textContent = "已达到常用比对数量（3 家），可直接生成结果，也可继续添加更多企业。";
  } else {
    elements.limitNotice.textContent = "";
  }
}

function openEditDialog(id: string): void {
  const capture = state.captures.find((item) => item.id === id);
  if (!capture) {
    return;
  }

  elements.editCompanyId.value = capture.id;
  elements.editCompanyName.value = capture.companyName;
  elements.editEstablishmentDate.value = capture.establishmentDate ?? "";
  elements.editStatus.value = capture.status ?? "";
  elements.editStatusDate.value = capture.statusAttention?.date ?? "";
  elements.editLegalRepresentative.value = capture.legalRepresentative ?? "";
  elements.editAddress.value = capture.address ?? "";
  elements.editPhones.value = capture.phones.join("、");
  elements.editEmail.value = getEmails(capture).join("、");
  elements.editShareholders.value = (capture.shareholders ?? []).join("、");
  elements.editExecutives.value = formatExecutives(capture.executives);
  renderEditChangeList(capture);
  elements.editDialog.showModal();
}

function renderEditChangeList(capture: CompanyCapture): void {
  const personnelChanges = capture.personnelChanges ?? [];
  const allChanges =
    capture.changeRecords && capture.changeRecords.length > 0 ? capture.changeRecords : personnelChanges;
  const personnelKeys = new Set(
    personnelChanges.map((record) => `${record.date}|${record.item}|${record.before}|${record.after}`),
  );

  elements.editChangeSummary.textContent =
    allChanges.length > 0
      ? `共 ${allChanges.length} 条；其中人员任职变更 ${personnelChanges.length} 条参与关联比对`
      : "未采集到人员类或住所类变更";
  elements.editChangeList.innerHTML =
    allChanges.length > 0
      ? allChanges
          .map((record) => {
            const isPersonnel = personnelKeys.has(`${record.date}|${record.item}|${record.before}|${record.after}`);
            const tag = isPersonnel
              ? '<span class="change-tag is-personnel">人员比对</span>'
              : '<span class="change-tag">住所</span>';
            return `
              <li class="change-entry">
                <div class="change-head">
                  <span class="change-date">${escapeHtml(record.date)}</span>
                  <span class="change-item">${escapeHtml(record.item)}</span>
                  ${tag}
                </div>
                <div class="change-before">变更前：${escapeHtml(record.before || "-")}</div>
                <div class="change-after">变更后：${escapeHtml(record.after || "-")}</div>
              </li>
            `;
          })
          .join("")
      : '<li class="empty-list">暂无历史变更</li>';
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
  const statusAttention = buildEditedStatusAttention(status, statusDate);
  const companyName = elements.editCompanyName.value.trim() || current.companyName;
  const updated: CompanyCapture = {
    ...current,
    companyName,
    shortName: makeCompanyShortName(companyName),
    establishmentDate: emptyToNull(elements.editEstablishmentDate.value),
    status,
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
  setStatus("已保存校正");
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
  const latestRecord = getLatestRecord();
  const latestResult = state.latestResult;
  elements.captureCurrent.disabled = isBusy;
  elements.generateComparison.disabled = isBusy || state.captures.length < 2;
  elements.clearCaptures.disabled = isBusy || state.captures.length === 0;
  elements.openDetail.disabled = isBusy || !latestRecord;
  elements.copyConclusion.disabled = isBusy || !latestResult;
  elements.exportExcel.disabled = isBusy || !latestRecord;
}

function setStatus(text: string): void {
  elements.statusText.textContent = text;
}

function fillProjectForm(project: AuditProject | null): void {
  elements.projectName.value = project?.name ?? "";
  elements.auditedEntity.value = project?.auditedEntity ?? "";
  elements.auditYear.value = project?.auditYear ?? "";
  elements.procurementMatter.value = project?.procurementMatter ?? "";
  elements.procurementDate.value = project?.procurementDate ?? "";
}

function renderProjectPanel(): void {
  elements.projectCount.textContent = `${state.projects.length} 个项目`;
  const options = ['<option value="">选择已保存项目</option>'];
  for (const project of state.projects) {
    options.push(
      `<option value="${escapeHtml(project.id)}"${currentProject?.id === project.id ? " selected" : ""}>${escapeHtml(project.name)}（${project.batches.length} 批）</option>`,
    );
  }
  elements.projectSelect.innerHTML = options.join("");
  if (!currentProject) {
    selectedBatchId = "";
    elements.projectBatchTarget.innerHTML = '<option value="">新增批次（不覆盖已有批次）</option>';
    elements.projectAnalysis.textContent = "尚未选择项目；填写项目信息后点击「保存到项目/新增批次」可创建并保存当前比对快照。";
    return;
  }
  if (selectedBatchId && !currentProject.batches.some((batch) => batch.id === selectedBatchId)) {
    selectedBatchId = "";
  }
  const batchOptions = ['<option value="">新增批次（不覆盖已有批次）</option>'];
  for (const batch of currentProject.batches) {
    batchOptions.push(
      `<option value="${escapeHtml(batch.id)}"${selectedBatchId === batch.id ? " selected" : ""}>更新批次：${escapeHtml(batch.name)}${batch.procurementDate ? `（${escapeHtml(batch.procurementDate)}）` : ""}</option>`,
    );
  }
  elements.projectBatchTarget.innerHTML = batchOptions.join("");
  const analysis = analyzeProject(currentProject);
  const purchaseCounts = analysis.purchaseStatusCounts;
  elements.projectAnalysis.textContent = `当前项目「${currentProject.name}」：${analysis.batchCount} 个批次、${analysis.uniqueCompanyCount} 家供应商；跨批次重复供应商 ${analysis.repeatedRecords.length} 家；重复供应商组合 ${analysis.fixedCombinations.length} 组（≥3 次提示 ${analysis.fixedCombinationAlerts.length} 组）；同日同组合疑似重复 ${analysis.suspectedDuplicateBatches.length} 组；企业同步变更 ${analysis.synchronizedChanges.length} 组；采购前后 6 个月内变更事实 ${analysis.timingFacts.length} 条；采购时点证据：有效 ${purchaseCounts.valid}、可能 ${purchaseCounts.possible}、非同期 ${purchaseCounts.sequential}、仅当前 ${purchaseCounts.current_only}、待核实 ${purchaseCounts.unknown}；人工排除 ${analysis.exclusionCount} 条。`;
}

async function saveProjectBatch(): Promise<void> {
  const record = getLatestRecord();
  if (!record) {
    throw new Error("请先生成比对结果");
  }
  const now = Date.now();
  const base =
    currentProject ??
    createEmptyProject({
      name: elements.projectName.value,
      auditedEntity: elements.auditedEntity.value,
      auditYear: elements.auditYear.value,
      procurementMatter: elements.procurementMatter.value,
      procurementDate: emptyToNull(elements.procurementDate.value),
      now,
    });
  const withMeta: AuditProject = {
    ...base,
    name: elements.projectName.value.trim() || base.name,
    auditedEntity: elements.auditedEntity.value.trim(),
    auditYear: elements.auditYear.value.trim(),
    procurementMatter: elements.procurementMatter.value.trim(),
    procurementDate: emptyToNull(elements.procurementDate.value),
    updatedAt: now,
  };
  const requestedBatchId = selectedBatchId || undefined;
  const next = addRecordAsBatch(withMeta, record, {
    batchId: requestedBatchId,
    batchName: elements.procurementMatter.value.trim() || "当前比对批次",
    procurementDate: emptyToNull(elements.procurementDate.value),
    now,
  });
  const response = await sendMessage<ProjectSaveResult>({ type: "projects.save", project: next });
  if (!response.ok) {
    throw new Error(response.error);
  }
  state.projects = response.data.projects;
  currentProject = next;
  const savedBatch = next.batches.find((batch) => batch.id === requestedBatchId) ?? next.batches[next.batches.length - 1];
  selectedBatchId = savedBatch?.id ?? "";
  fillProjectForm(next);
  renderProjectPanel();
  setStatus(`已保存项目「${next.name}」及当前比对批次`);
}

async function exportProjectJson(): Promise<void> {
  if (!currentProject) {
    throw new Error("请先选择或保存项目");
  }
  const dataUrl = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(currentProject, null, 2))}`;
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `${currentProject.name || "审计项目"}-v2.json`.replace(/[\\/:*?"<>|]/g, "_");
  link.click();
  setStatus("项目 JSON 已导出（仅本地）");
}

async function importProjectFile(): Promise<void> {
  const file = elements.projectImport.files?.[0];
  if (!file) {
    return;
  }
  const project = importProjectJson(await file.text());
  const response = await sendMessage<ProjectSaveResult>({ type: "projects.save", project });
  if (!response.ok) {
    throw new Error(response.error);
  }
  state.projects = response.data.projects;
  currentProject = project;
  selectedBatchId = "";
  fillProjectForm(project);
  renderProjectPanel();
  elements.projectImport.value = "";
  setStatus(`已导入项目「${project.name}」`);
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
): CompanyCapture["statusAttention"] {
  const matched = findStatusAttentionMatch(status);
  if (!matched) {
    return null;
  }

  return {
    kind: matched[0],
    date,
    label: matched[1],
    rawText: [status, date].filter(Boolean).join(" "),
  };
}
