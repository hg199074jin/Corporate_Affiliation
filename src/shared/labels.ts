import type { EvidenceStrength, RiskLevel, StatusAttentionKind } from "./types";

export const RISK_LABELS: Record<RiskLevel, string> = {
  high: "高风险",
  medium: "中风险",
  low: "低风险/待核实",
  none: "未发现明显关联",
};

export const STRENGTH_LABELS: Record<EvidenceStrength, string> = {
  strong: "强命中",
  suspicious: "疑似命中",
  statusAttention: "高度关注",
};

export const STATUS_ATTENTION_KIND_LABELS: Record<StatusAttentionKind, string> = {
  cancellation: "注销",
  revocation: "吊销",
  abnormal: "经营异常",
  moveOut: "迁出",
  other: "撤销",
};

export const STATUS_ATTENTION_KIND_KEYWORDS: ReadonlyArray<readonly [StatusAttentionKind, string]> = [
  ["cancellation", STATUS_ATTENTION_KIND_LABELS.cancellation],
  ["revocation", STATUS_ATTENTION_KIND_LABELS.revocation],
  ["other", STATUS_ATTENTION_KIND_LABELS.other],
  ["abnormal", STATUS_ATTENTION_KIND_LABELS.abnormal],
  ["moveOut", STATUS_ATTENTION_KIND_LABELS.moveOut],
];

export function findStatusAttentionMatch(
  status: string | null | undefined,
): readonly [StatusAttentionKind, string] | undefined {
  if (!status) {
    return undefined;
  }

  return STATUS_ATTENTION_KIND_KEYWORDS.find(([, label]) => status.includes(label));
}
