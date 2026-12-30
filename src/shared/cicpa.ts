import type { CompanyCapture, DataSource } from "./types";

export const CICPA_PLATFORM_HOST = "zsk-cmis.cicpa.org.cn";
export const CICPA_PLATFORM_PATH = "/companylibrarynew";

export function isCicpaCompanyDetailUrl(url: string | null | undefined): boolean {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname.toLowerCase() === CICPA_PLATFORM_HOST &&
      parsed.pathname.startsWith(CICPA_PLATFORM_PATH) &&
      (parsed.hash.includes("/snapshot") || parsed.searchParams.has("orgid") || parsed.href.includes("orgid="))
    );
  } catch {
    return false;
  }
}

export function getCaptureSource(company: Pick<CompanyCapture, "source"> | null | undefined): DataSource {
  return company?.source === "cicpa" ? "cicpa" : "riskbird";
}

export function sourceLabel(source: DataSource): string {
  return source === "cicpa" ? "中注协企业数据库（同花顺）" : "风鸟";
}

export function isSupportedCaptureUrl(url: string | null | undefined): boolean {
  return isCicpaCompanyDetailUrl(url) || isRiskbirdDetailUrl(url);
}

function isRiskbirdDetailUrl(url: string | null | undefined): boolean {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return /(^|\.)riskbird\.com$/i.test(parsed.hostname) && /\/ent\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}
