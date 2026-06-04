const RISKBIRD_HOST = "www.riskbird.com";
const RISKBIRD_ENT_PATH = "/ent/";

export function isRiskbirdCompanyDetailUrl(url: string | undefined | null): boolean {
  if (!url) {
    return false;
  }
  try {
    const parsedUrl = new URL(url);
    return parsedUrl.hostname === RISKBIRD_HOST && parsedUrl.pathname.includes(RISKBIRD_ENT_PATH);
  } catch {
    return false;
  }
}
