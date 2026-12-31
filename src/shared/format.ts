import type { CompanyCapture, PersonnelChangeRecord } from "./types";

const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);
}

export function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

export function formatDateTime(timestamp: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(timestamp);
}

export function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, maxLength)}…`;
}

export function emptyToNull(value: string): string | null {
  const normalized = value.trim();
  return normalized ? normalized : null;
}

export function splitList(value: string): string[] {
  return value.split(/[、,，;；\s]+/).map((item) => item.trim()).filter(Boolean);
}

export function getEmails(capture: { email?: string | null; emails?: string[] | null }): string[] {
  if (capture.emails?.length) {
    return capture.emails;
  }
  if (capture.email) {
    return [capture.email];
  }
  return [];
}

export function getCompanyDisplayName(company: Pick<CompanyCapture, "companyName" | "shortName">): string {
  return company.shortName || company.companyName;
}

export function formatPersonnelChange(record: PersonnelChangeRecord): string {
  const parts: string[] = [];
  if (record.left?.length) {
    parts.push(`退出：${record.left.join("、")}`);
  }
  if (record.joined?.length) {
    parts.push(`新增：${record.joined.join("、")}`);
  }
  if (parts.length === 0) {
    parts.push(`${record.before || "-"} → ${record.after || "-"}`);
  }
  return `${record.date} ${record.item}（${parts.join("；")}）`;
}

export function formatPersonnelChanges(records: PersonnelChangeRecord[] | null | undefined): string {
  return (records ?? []).map(formatPersonnelChange).join("；");
}

const MISSING_FIELD_LABELS: Record<string, string> = {
  companyName: "企业名称",
  status: "登记状态",
  establishmentDate: "成立日期",
  legalRepresentative: "法定代表人/经营者",
  address: "注册地址",
  phones: "联系电话",
  email: "电子邮箱",
  executives: "主要职员",
};

export function formatFieldLabel(field: string): string {
  return MISSING_FIELD_LABELS[field] ?? field;
}
