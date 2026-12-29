export interface AddressParts {
  raw: string;
  normalized: string;
  province: string;
  city: string;
  district: string;
  road: string;
  houseNumber: string;
  building: string;
  room: string;
  isCentralized: boolean;
}

export type AddressMatchLevel = "exact" | "hierarchy" | "weak" | "none";

export interface AddressMatch {
  level: AddressMatchLevel;
  reason: string;
}

const CENTRALIZED_ADDRESS_PATTERN =
  /集群注册|集中登记|集中注册|托管|孵化器|众创空间|虚拟地址|商务秘书|地址挂靠|创业园|产业园|工业园|写字楼托管/;

export function parseAddress(value: string | null | undefined): AddressParts {
  const raw = (value ?? "").normalize("NFKC").trim();
  const normalized = compactAddress(raw);
  let rest = normalized;
  let province = "";
  let city = "";
  let district = "";

  const provinceMatch = rest.match(/^(.{2,8}?(?:省|自治区|特别行政区))/) ?? rest.match(/^(北京市|上海市|天津市|重庆市)/);
  if (provinceMatch) {
    province = provinceMatch[1];
    rest = rest.slice(province.length);
  }
  const cityMatch = rest.match(/^(.{2,8}?(?:市|自治州|地区|盟))/);
  if (cityMatch && !/^[\u4e00-\u9fa5]{2}区/.test(cityMatch[1])) {
    city = cityMatch[1];
    rest = rest.slice(city.length);
  }
  const districtMatch = rest.match(/^(.{2,8}?(?:区|县|旗|自治县))/);
  if (districtMatch) {
    district = districtMatch[1];
    rest = rest.slice(district.length);
  }

  const road = rest.match(/([\u4e00-\u9fa5A-Za-z0-9]+?(?:路|街|大道|巷|弄|道))/)?.[1] ?? "";
  const houseNumber = rest.match(/(\d+号(?:院)?)/)?.[1] ?? "";
  const building = rest.match(/([A-Za-z0-9\u4e00-\u9fa5]+?(?:号楼|号院|栋|幢|座|楼))/)?.[1] ?? "";
  const roomTokens = Array.from(rest.matchAll(/(\d+(?:-\d+)?(?:室|层)|[A-Za-z0-9]+单元)/g)).map((m) => m[0]);
  const room = roomTokens.join("");
  const detail = rest;

  return {
    raw,
    normalized,
    province,
    city,
    district,
    road,
    houseNumber,
    building,
    room,
    isCentralized: CENTRALIZED_ADDRESS_PATTERN.test(raw),
  };
}

export function compareAddresses(left: AddressParts, right: AddressParts): AddressMatch {
  if (!left.normalized || !right.normalized) {
    return { level: "none", reason: "地址为空" };
  }
  const leftCore = coreDetail(left);
  const rightCore = coreDetail(right);
  if (leftCore && leftCore === rightCore) {
    const regionConflict = hasRegionConflict(left, right);
    if (regionConflict) {
      return { level: "none", reason: "核心地址相同但省市区冲突" };
    }
    if (left.normalized === right.normalized || !regionConflict) {
      return { level: "exact", reason: `核心地址一致：${leftCore}` };
    }
  }
  if (hasRegionConflict(left, right)) {
    return { level: "none", reason: "省市区不一致" };
  }
  if (left.road && right.road && left.road === right.road && left.houseNumber && left.houseNumber === right.houseNumber) {
    if (left.building && right.building && left.building === right.building && left.room && right.room && left.room === right.room) {
      return { level: "hierarchy", reason: `同路同号同楼同室：${left.road}${left.houseNumber}${left.building}${left.room}` };
    }
    if (left.building && right.building && left.building === right.building) {
      return { level: "hierarchy", reason: `同路同号同楼栋：${left.road}${left.houseNumber}${left.building}` };
    }
    if (left.building && left.room && right.building && right.room) {
      return { level: "weak", reason: `同路同号，但楼栋/房间不同：${left.building}${left.room} / ${right.building}${right.room}` };
    }
    return { level: "hierarchy", reason: `同路同号：${left.road}${left.houseNumber}` };
  }
  if (left.building && right.building && left.building === right.building && sameCityDistrict(left, right)) {
    return { level: "hierarchy", reason: `同楼栋：${left.building}` };
  }
  if (sameCityDistrict(left, right) && left.road && right.road && left.road === right.road) {
    return { level: "weak", reason: `同区域同道路：${left.road}` };
  }
  return { level: "none", reason: "未命中地址层级" };
}

export function coreDetail(parts: AddressParts): string {
  let text = parts.normalized;
  if (parts.province && text.startsWith(parts.province)) {
    text = text.slice(parts.province.length);
  }
  if (parts.city && text.startsWith(parts.city)) {
    text = text.slice(parts.city.length);
  }
  if (parts.district && text.startsWith(parts.district)) {
    text = text.slice(parts.district.length);
  }
  return text;
}

export function isCentralizedAddress(value: string | null | undefined): boolean {
  return CENTRALIZED_ADDRESS_PATTERN.test(value ?? "");
}

function compactAddress(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[，,。.;；、'"“”‘’()（）\[\]【】\-—_]/g, "");
}

function hasRegionConflict(left: AddressParts, right: AddressParts): boolean {
  if (left.province && right.province && left.province !== right.province) {
    return true;
  }
  if (left.city && right.city && left.city !== right.city) {
    return true;
  }
  if (left.district && right.district && left.district !== right.district) {
    return true;
  }
  return false;
}

function sameCityDistrict(left: AddressParts, right: AddressParts): boolean {
  if (hasRegionConflict(left, right)) {
    return false;
  }
  return Boolean(
    (left.district && right.district && left.district === right.district) ||
      (left.city && right.city && left.city === right.city),
  );
}
