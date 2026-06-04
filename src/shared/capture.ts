import type { CompanyCapture } from "./types";

export function getAbnormalDate(capture: Pick<CompanyCapture, "statusAttention">): string | null {
  return capture.statusAttention?.kind === "abnormal" ? capture.statusAttention.date : null;
}
