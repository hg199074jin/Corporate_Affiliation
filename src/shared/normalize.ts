type NullableText = string | null | undefined;

const COMPANY_SUFFIXES = [
  "股份有限公司",
  "有限责任公司",
  "有限公司",
  "集团有限公司",
  "集团",
  "公司",
];

const INDUSTRY_SUFFIXES = [
  "科技",
  "智能",
  "数据",
  "信息技术",
  "技术",
  "咨询",
  "服务",
];

const REGION_PREFIXES = [
  "北京",
  "上海",
  "天津",
  "重庆",
  "杭州",
  "苏州",
  "广州",
  "深圳",
  "南京",
  "成都",
  "武汉",
  "西安",
  "郑州",
];

function normalizeText(value: NullableText): string {
  return value?.normalize("NFKC").trim() ?? "";
}

export function normalizePersonName(value: NullableText): string {
  return normalizeText(value).replace(/\s+/g, "").toLowerCase();
}

export function normalizePhone(value: NullableText): string {
  const text = normalizeText(value).replace(/^\+?86\s*/, "");
  return text.replace(/[^\d*]/g, "");
}

export function normalizePhoneList(values: Array<NullableText> | null | undefined): string[] {
  const normalized = values?.map(normalizePhone).filter(Boolean) ?? [];
  return Array.from(new Set(normalized));
}

export function getPhoneTail(value: NullableText, minVisibleDigits = 4): string {
  const normalized = normalizePhone(value);
  const match = normalized.match(/(\d+)$/);
  if (!match || match[1].length < minVisibleDigits) {
    return "";
  }
  return match[1].slice(-minVisibleDigits);
}

export function normalizeEmail(value: NullableText): string {
  const email = normalizeText(value).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "";
  }
  return email;
}

export function extractEmailDomain(value: NullableText): string {
  const email = normalizeEmail(value);
  const domain = email.split("@")[1];
  return domain ?? "";
}

export function normalizeAddressTokens(value: NullableText): string[] {
  let text = normalizeText(value).replace(/\s+/g, "");
  if (!text) {
    return [];
  }

  text = dropAdministrativePrefix(text);

  const roughTokens =
    text.match(/[A-Za-z0-9\u4e00-\u9fff]+?(?:路|街|道|号|幢|栋|室|园区|大厦|广场|中心)|[\u4e00-\u9fff]{2,}/g) ?? [];
  const tokens = roughTokens.flatMap(splitAddressToken);

  return tokens
    .map((token) => token.trim())
    .filter((token) => token.length >= 2)
    .filter((token) => !/^(省|市|区|县|镇|乡|村)$/.test(token));
}

export function makeCompanyShortName(companyName: NullableText): string {
  let shortName = normalizeText(companyName).replace(/\s+/g, "");
  if (!shortName) {
    return "";
  }

  for (const suffix of COMPANY_SUFFIXES) {
    if (shortName.endsWith(suffix)) {
      shortName = shortName.slice(0, -suffix.length);
      break;
    }
  }

  for (const prefix of REGION_PREFIXES) {
    if (shortName.startsWith(prefix) && shortName.length > prefix.length + 1) {
      shortName = shortName.slice(prefix.length);
      break;
    }
  }

  if (shortName.endsWith("文化传播") && shortName.length > "文化传播".length + 1) {
    return `${shortName.slice(0, -"文化传播".length)}文化`;
  }

  for (const suffix of INDUSTRY_SUFFIXES) {
    if (shortName.endsWith(suffix) && shortName.length > suffix.length + 1) {
      shortName = shortName.slice(0, -suffix.length);
      break;
    }
  }

  return shortName;
}

function dropAdministrativePrefix(value: string): string {
  let text = value;
  let changed = true;

  while (changed) {
    const previous = text;
    text = text
      .replace(/^[\u4e00-\u9fff]{2,4}省/, "")
      .replace(/^[\u4e00-\u9fff]{2,4}市/, "")
      .replace(/^[\u4e00-\u9fff]{2,5}(?<!园)(?:新区|区|县|自治县)/, "");
    changed = text !== previous;
  }

  return text;
}

function splitAddressToken(token: string): string[] {
  const placeToken = token.match(/^([\u4e00-\u9fff]{2})([\u4e00-\u9fff]+)(园区)$/);
  if (placeToken) {
    return [placeToken[1], placeToken[2], placeToken[3]];
  }

  const unitTokens = token.match(/\d+(?:号|幢|栋|室)|[A-Za-z0-9\u4e00-\u9fff]+?(?:路|街|道|大厦|广场|中心)/g);
  return unitTokens ?? [token];
}
