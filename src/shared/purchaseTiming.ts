import { normalizePersonName } from "./normalize";
import { buildRoleIntervals, type RoleInterval } from "./roleTimeline";
import type { CompanyCapture, EvidenceItem } from "./types";

export type PurchaseValidity = NonNullable<EvidenceItem["asOfPurchaseStatus"]>;

export interface PurchaseEvaluation {
  status: PurchaseValidity;
  note: string;
  effectivePeriod?: { start: string | null; end: string | null } | null;
}

const ROLE_BASED_KINDS = new Set<EvidenceItem["kind"]>([
  "legalRepresentative",
  "samePersonName",
  "historicalOverlap",
  "historicalOverlapPossible",
  "historicalSequential",
]);

const NON_TIMELINE_UNKNOWN_KINDS = new Set<EvidenceItem["kind"]>([
  "historicalAddress",
  "commonBidding",
  "commonLicense",
  "shareholderHistory",
  "commonRecruitment",
]);

function normalizeIsoDate(value: string | null | undefined): string | null {
  const matched = (value ?? "").trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!matched) {
    return null;
  }
  return `${matched[1]}-${matched[2].padStart(2, "0")}-${matched[3].padStart(2, "0")}`;
}

function capturedOn(company: CompanyCapture): string | null {
  if (!Number.isFinite(company.capturedAt)) {
    return null;
  }
  const date = new Date(company.capturedAt);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function lifecycleBlockAtPurchase(
  company: CompanyCapture,
  purchaseDate: string,
): { blocked: boolean; note: string } {
  const established = normalizeIsoDate(company.establishmentDate);
  if (established && purchaseDate < established) {
    return {
      blocked: true,
      note: `${company.companyName}成立于${established}，采购日${purchaseDate}尚未成立`,
    };
  }
  const cancellation =
    company.statusAttention?.kind === "cancellation" && company.statusAttention.date
      ? normalizeIsoDate(company.statusAttention.date)
      : null;
  if (cancellation && purchaseDate >= cancellation) {
    return {
      blocked: true,
      note: `${company.companyName}已于${cancellation}注销，页面字段属于注销前留存信息，不能作为采购日${purchaseDate}当前有效事实`,
    };
  }
  return { blocked: false, note: "" };
}

function evaluatePeriodAtPurchase(
  period: { start: string | null; end: string | null },
  purchaseDate: string,
): PurchaseEvaluation {
  const { start, end } = period;
  if (start && purchaseDate < start) {
    return {
      status: "sequential",
      note: `采购日${purchaseDate}早于证据有效期间起始日${start}，采购时点尚未形成该证据事实`,
      effectivePeriod: period,
    };
  }
  if (end && purchaseDate >= end) {
    return {
      status: "sequential",
      note: `证据有效期间已于${end}结束（按公示变更日期），采购日${purchaseDate}不在有效期内`,
      effectivePeriod: period,
    };
  }
  if (start) {
    return {
      status: "valid",
      note: `采购日${purchaseDate}位于证据有效期内（${start}至${end ?? "至今"}）`,
      effectivePeriod: period,
    };
  }
  return {
    status: "possible",
    note: "证据有效期间起始日期未公示，采购日是否处于有效期内待核实",
    effectivePeriod: period,
  };
}

function companyPersonState(
  company: CompanyCapture,
  personKey: string,
  purchaseDate: string,
): { state: "active" | "possible" | "inactive" | "unknown"; interval?: RoleInterval } {
  const intervals = buildRoleIntervals(company).filter((interval) => interval.personKey === personKey);
  if (intervals.length === 0) {
    return { state: "unknown" };
  }
  let possible: RoleInterval | undefined;
  for (const interval of intervals) {
    const afterStart = interval.startDate === null || purchaseDate >= interval.startDate;
    const beforeEnd = interval.endDate === null || purchaseDate < interval.endDate;
    if (!afterStart || !beforeEnd) {
      continue;
    }
    if (interval.endDate === null) {
      const captureDate = capturedOn(company);
      if (!captureDate || purchaseDate > captureDate) {
        possible = interval;
        continue;
      }
    }
    if (interval.startDate !== null) {
      return { state: "active", interval };
    }
    possible = interval;
  }
  if (possible) {
    return { state: "possible", interval: possible };
  }
  return { state: "inactive" };
}

function historyCoverageIncomplete(company: CompanyCapture): string | null {
  const status = company.moduleStatus?.changeRecords;
  if (!status) {
    return "未记录变更信息采集覆盖状态";
  }
  if (status.state === "loaded" || status.state === "empty") {
    if (status.expected !== null && status.collected < status.expected) {
      return `变更信息已采${status.collected}/${status.expected}条，仍不完整`;
    }
    return null;
  }
  return `变更信息状态为${status.state}，已采${status.collected}${status.expected !== null ? `/${status.expected}` : ""}条`;
}

function evaluateRoleEvidence(
  evidence: EvidenceItem,
  companies: CompanyCapture[],
  purchaseDate: string,
): PurchaseEvaluation {
  const personKey = normalizePersonName(evidence.matchedValue);
  if (!personKey) {
    return { status: "unknown", note: "证据未包含可核对的姓名，采购时点有效性待核实" };
  }
  const states = companies.map((company) => companyPersonState(company, personKey, purchaseDate));
  if (states.some((state) => state.state === "inactive")) {
    return {
      status: "sequential",
      note: `按公示任职/持股区间（以变更日期为界），采购日${purchaseDate}并非相关主体均处于有效任职/持股期内（未任职、已离任或处于退出后空档），采购时点未形成同期关系`,
      effectivePeriod: null,
    };
  }
  if (states.every((state) => state.state === "active")) {
    const starts = states.map((state) => state.interval?.startDate ?? null).filter((value): value is string => Boolean(value));
    const ends = states
      .map((state) => state.interval?.endDate ?? null)
      .filter((value): value is string => Boolean(value))
      .sort();
    return {
      status: "valid",
      note: `按公示任职/持股区间，采购日${purchaseDate}相关主体均处于有效期内`,
      effectivePeriod: {
        start: starts.length > 0 ? starts.sort()[starts.length - 1] : null,
        end: ends.length > 0 ? ends[0] : null,
      },
    };
  }
  if (states.some((state) => state.state === "possible" || state.state === "active")) {
    const ends = states
      .map((state) => state.interval?.endDate ?? null)
      .filter((value): value is string => Boolean(value))
      .sort();
    return {
      status: "possible",
      note: `采购日${purchaseDate}部分主体的任职/持股起始日期未公示或区间不完整，是否同期有效待核实`,
      effectivePeriod: { start: null, end: ends.length > 0 ? ends[0] : null },
    };
  }
  return {
    status: "unknown",
    note: "未能从公示任职/持股区间判断采购时点是否同期有效，待核实",
    effectivePeriod: null,
  };
}

export function evaluateEvidenceAtPurchase(
  evidence: EvidenceItem,
  companies: CompanyCapture[],
  purchaseDateInput: string | null | undefined,
): PurchaseEvaluation {
  const purchaseDate = normalizeIsoDate(purchaseDateInput);
  if (!purchaseDate) {
    return {
      status: "unknown",
      note: "未提供有效采购日期，采购时点有效性待核实，不能表述为采购当时已关联",
      effectivePeriod: evidence.effectivePeriod ?? null,
    };
  }
  const targetCompanies = evidence.companyIds.map((companyId) =>
    companies.find((company) => company.id === companyId),
  );
  if (targetCompanies.length === 0 || targetCompanies.some((company) => !company)) {
    return {
      status: "unknown",
      note: "部分或全部涉及企业采集快照缺失，无法完整评估采购时点有效性，待核实",
      effectivePeriod: evidence.effectivePeriod ?? null,
    };
  }
  const completeCompanies = targetCompanies as CompanyCapture[];
  const captureDates = completeCompanies.map(capturedOn);
  const sameDaySnapshot =
    captureDates.length === completeCompanies.length &&
    captureDates.every((date) => date !== null) &&
    captureDates.every((date) => date === purchaseDate);

  const lifecycleBlocks = completeCompanies
    .map((company) => lifecycleBlockAtPurchase(company, purchaseDate))
    .filter((item) => item.blocked);
  if (lifecycleBlocks.length > 0) {
    return {
      status: "sequential",
      note: `${lifecycleBlocks.map((item) => item.note).join("；")}；注销主体留存信息与新设主体重合仅作历史承接线索，不认定为采购日当前有效任职、联系电话或共同控制`,
      effectivePeriod: evidence.effectivePeriod ?? null,
    };
  }

  if (ROLE_BASED_KINDS.has(evidence.kind)) {
    let evaluation = evaluateRoleEvidence(evidence, completeCompanies, purchaseDate);
    const historicalKind =
      evidence.kind === "historicalOverlap" ||
      evidence.kind === "historicalOverlapPossible" ||
      evidence.kind === "historicalSequential";
    if (!historicalKind && sameDaySnapshot && evaluation.status !== "sequential") {
      return {
        status: "valid",
        note: `采集日与采购日均为${purchaseDate}，当前页面显示双方均存在该人员信息，可作为当日筛查快照（仍以公示信息为准）`,
        effectivePeriod: evaluation.effectivePeriod ?? evidence.effectivePeriod ?? null,
      };
    }
    if (evaluation.status === "valid" || evaluation.status === "sequential") {
      const incomplete = completeCompanies
        .map((company) => ({ company, reason: historyCoverageIncomplete(company) }))
        .find((item) => item.reason);
      if (incomplete) {
        if (evaluation.status === "valid") {
          return {
            status: "possible",
            note: `${incomplete.company.companyName}：${incomplete.reason}；历史变更公示不完整，缺失变更可能影响任职/持股区间，不能证明采购日持续有效，待核实`,
            effectivePeriod: evaluation.effectivePeriod,
          };
        }
        return {
          status: "unknown",
          note: `${incomplete.company.companyName}：${incomplete.reason}；历史变更公示不完整，缺失的加入/退出变更可能改变区间，不能确认采购日为非同期，待核实`,
          effectivePeriod: null,
        };
      }
    }
    return evaluation;
  }
  if (evidence.effectivePeriod && (evidence.effectivePeriod.start || evidence.effectivePeriod.end)) {
    return evaluatePeriodAtPurchase(evidence.effectivePeriod, purchaseDate);
  }
  if (NON_TIMELINE_UNKNOWN_KINDS.has(evidence.kind)) {
    return {
      status: "unknown",
      note: `该历史/公告类证据未建立完整有效期，采购日${purchaseDate}是否已存在或同日有效待核实`,
      effectivePeriod: evidence.effectivePeriod ?? null,
    };
  }
  if (sameDaySnapshot) {
    return {
      status: "valid",
      note: `采集日与采购日均为${purchaseDate}，当前页面快照可作为当日筛查依据（仍以公示信息为准）`,
      effectivePeriod: evidence.effectivePeriod ?? null,
    };
  }
  const knownCaptureDates = captureDates.filter((date): date is string => Boolean(date));
  if (knownCaptureDates.length === 0) {
    return {
      status: "unknown",
      note: "缺少采集日期，无法判断当前页面证据在采购日是否有效，待核实",
      effectivePeriod: evidence.effectivePeriod ?? null,
    };
  }
  return {
    status: "current_only",
    note: `仅反映采集日${Array.from(new Set(knownCaptureDates)).join("、")}页面当前快照；不能证明采购日${purchaseDate}当时已存在或仍有效，采购时点待核实`,
    effectivePeriod: evidence.effectivePeriod ?? null,
  };
}

export function annotateEvidenceAtPurchase(
  evidence: EvidenceItem,
  companies: CompanyCapture[],
  purchaseDate: string | null | undefined,
): EvidenceItem {
  const evaluation = evaluateEvidenceAtPurchase(evidence, companies, purchaseDate);
  return {
    ...evidence,
    asOfPurchaseStatus: evaluation.status,
    asOfPurchaseNote: evaluation.note,
    effectivePeriod:
      evaluation.effectivePeriod !== undefined ? evaluation.effectivePeriod : evidence.effectivePeriod ?? null,
  };
}
