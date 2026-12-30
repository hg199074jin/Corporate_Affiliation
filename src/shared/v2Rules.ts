import { classifyAddressCandidate, compareAddresses, coreDetail, parseAddress } from "./address";
import { evidenceAppliesToPair, scoreEvidenceFacts } from "./scoring";
import type {
  CompanyCapture,
  AdministrativeLicense,
  AddressRecord,
  BiddingRecord,
  QualificationCertificate,
  RecruitmentRecord,
  EvidenceItem,
  EvidenceKind,
  EvidenceSourceRef,
  EvidenceStrength,
  PairAssessment,
  RiskLevel,
} from "./types";

export interface RuleEvidenceDraft {
  kind: EvidenceKind;
  strength: EvidenceStrength;
  riskLevel: RiskLevel;
  fieldLabel: string;
  matchedValue: string;
  originalValues: string[];
  normalizedValues: string[];
  description: string;
  ruleId?: string;
  riskPriority?: "H" | "M" | "L" | "info" | "dedup";
  factKey?: string;
  identityStatus?: string;
  evidenceConfidence?: "exact" | "high" | "medium" | "low";
  relationType?: string;
  effectivePeriod?: { start: string | null; end: string | null } | null;
  asOfPurchaseStatus?: "valid" | "possible" | "sequential" | "current_only" | "unknown";
  originalText?: string;
  sourceRefs?: EvidenceSourceRef[];
}

export function analyzeCurrentAddressDraft(first: CompanyCapture, second: CompanyCapture): RuleEvidenceDraft | null {
  const left = parseAddress(first.address);
  const right = parseAddress(second.address);
  const match = compareAddresses(left, right);
  if (match.level !== "exact") {
    return null;
  }
  const centralized = left.isCentralized || right.isCentralized;
  const normalized = coreDetail(left);
  return {
    kind: "addressExact",
    strength: centralized ? "suspicious" : "strong",
    riskLevel: centralized ? "low" : "high",
    fieldLabel: "注册地址",
    matchedValue: normalized || left.normalized,
    originalValues: [first.address ?? "", second.address ?? ""],
    normalizedValues: [normalized],
    description: centralized
      ? `两家企业注册地址一致（${normalized}），可能为集中注册/托管/园区地址，建议核实实际经营场所`
      : `两家企业注册地址精确一致（${normalized}）`,
    ruleId: "A01",
    riskPriority: centralized ? "M" : "H",
    evidenceConfidence: "exact",
    relationType: "same_registered_address",
    identityStatus: "address_exact",
    asOfPurchaseStatus: "current_only",
    originalText: `${first.address ?? ""} / ${second.address ?? ""}`,
  };
}

export function analyzeHistoricalAddresses(first: CompanyCapture, second: CompanyCapture): RuleEvidenceDraft[] {
  const drafts: RuleEvidenceDraft[] = [];
  const leftRecords: AddressRecord[] =
    first.addressRecords && first.addressRecords.length > 0
      ? first.addressRecords
      : first.address
        ? [{ address: first.address, kind: "registered" as const, date: null, sourceSection: "工商信息-注册地址" }]
        : [];
  const rightRecords: AddressRecord[] =
    second.addressRecords && second.addressRecords.length > 0
      ? second.addressRecords
      : second.address
        ? [{ address: second.address, kind: "registered" as const, date: null, sourceSection: "工商信息-注册地址" }]
        : [];
  const trustedRecords = (records: AddressRecord[]): AddressRecord[] =>
    records.filter((record) =>
      record.verificationStatus
        ? record.verificationStatus === "verified"
        : classifyAddressCandidate(record.address) === "address",
    );
  const leftUsable = trustedRecords(leftRecords);
  const rightUsable = trustedRecords(rightRecords);
  for (const left of leftUsable) {
    for (const right of rightUsable) {
      if (left.kind === "registered" && right.kind === "registered") {
        continue;
      }
      const match = compareAddresses(parseAddress(left.address), parseAddress(right.address));
      if (match.level !== "exact" && match.level !== "hierarchy") {
        continue;
      }
      const centralized = parseAddress(left.address).isCentralized || parseAddress(right.address).isCentralized;
      const isCrossField =
        (left.kind === "communication" || left.kind === "business" || right.kind === "communication" || right.kind === "business") &&
        !(left.kind === "historical" && right.kind === "historical");
      drafts.push({
        kind: "historicalAddress",
        strength: match.level === "exact" && !centralized ? "suspicious" : "suspicious",
        riskLevel: "low",
        fieldLabel: isCrossField ? "跨字段地址" : "历史地址",
        matchedValue: `${left.address} ↔ ${right.address}`,
        originalValues: [left.address, right.address],
        normalizedValues: [match.level],
        description: `${isCrossField ? "跨字段地址匹配" : "历史地址匹配"}（${match.reason}）：${first.shortName || first.companyName}「${left.address}」（${left.date ?? "当前"}，${left.sourceSection}）与${second.shortName || second.companyName}「${right.address}」（${right.date ?? "当前"}，${right.sourceSection}），请按时间核对实际经营/注册地址`,
        ruleId: isCrossField ? "A02" : "A04",
        riskPriority: centralized ? "L" : "M",
        evidenceConfidence: match.level === "exact" ? "high" : "medium",
        relationType: "historical_address_match",
        effectivePeriod: null,
        asOfPurchaseStatus: "unknown",
        originalText: `${left.date ?? "当前"}：${left.address} / ${right.date ?? "当前"}：${right.address}`,
      });
    }
  }
  return dedupeDrafts(drafts);
}

export function analyzeEquityAndControl(first: CompanyCapture, second: CompanyCapture): RuleEvidenceDraft[] {
  const drafts: RuleEvidenceDraft[] = [];
  const firstName = compactName(first.companyName);
  const secondName = compactName(second.companyName);
  const firstLegalHolders = new Map<string, string>();
  const secondLegalHolders = new Map<string, string>();

  for (const holder of first.shareholderDetails ?? []) {
    if (holder.entityType === "legal") {
      firstLegalHolders.set(compactName(holder.name), holder.ratioText || holder.ratio?.toString() || "");
    }
  }
  for (const holder of second.shareholderDetails ?? []) {
    if (holder.entityType === "legal") {
      secondLegalHolders.set(compactName(holder.name), holder.ratioText || holder.ratio?.toString() || "");
    }
  }

  const firstDirect = new Map((first.outboundInvestments ?? []).map((item) => [compactName(item.companyName), item]));
  const secondDirect = new Map((second.outboundInvestments ?? []).map((item) => [compactName(item.companyName), item]));

  if (firstLegalHolders.has(secondName)) {
    drafts.push(equityDraft(first, second, "E01", `股东层面直接持股：${second.companyName}是${first.companyName}的股东（${firstLegalHolders.get(secondName) || "比例未披露"}）`, second.companyName, `${second.companyName} → ${first.companyName}`, "direct_shareholding"));
  }
  if (secondLegalHolders.has(firstName)) {
    drafts.push(equityDraft(first, second, "E01", `股东层面直接持股：${first.companyName}是${second.companyName}的股东（${secondLegalHolders.get(firstName) || "比例未披露"}）`, first.companyName, `${first.companyName} → ${second.companyName}`, "direct_shareholding"));
  }
  const firstHoldsSecond = firstDirect.get(secondName);
  if (firstHoldsSecond) {
    drafts.push(equityDraft(first, second, "E01", `对外投资直接持股：${first.companyName}直接投资${second.companyName}（${firstHoldsSecond.ratioText || "比例未披露"}）`, second.companyName, `${first.companyName} → ${second.companyName}（${firstHoldsSecond.ratioText ?? "比例未披露"}）`, "direct_investment"));
  }
  const secondHoldsFirst = secondDirect.get(firstName);
  if (secondHoldsFirst) {
    drafts.push(equityDraft(first, second, "E01", `对外投资直接持股：${second.companyName}直接投资${first.companyName}（${secondHoldsFirst.ratioText || "比例未披露"}）`, first.companyName, `${second.companyName} → ${first.companyName}（${secondHoldsFirst.ratioText ?? "比例未披露"}）`, "direct_investment"));
  }

  for (const [holderName, firstRatio] of firstLegalHolders) {
    const secondRatio = secondLegalHolders.get(holderName);
    if (secondRatio === undefined || holderName === firstName || holderName === secondName) {
      continue;
    }
    const display = (first.shareholderDetails ?? []).find((item) => compactName(item.name) === holderName)?.name ?? holderName;
    const firstNumeric = (first.shareholderDetails ?? []).find((item) => compactName(item.name) === holderName)?.ratio ?? null;
    const secondNumeric = (second.shareholderDetails ?? []).find((item) => compactName(item.name) === holderName)?.ratio ?? null;
    const commonControlling = (firstNumeric ?? 0) >= 50 && (secondNumeric ?? 0) >= 50;
    drafts.push({
      kind: commonControlling ? "commonControl" : "commonCorporateShareholder",
      strength: commonControlling ? "strong" : "suspicious",
      riskLevel: commonControlling ? "high" : "low",
      fieldLabel: commonControlling ? "共同控股股东" : "共同法人股东",
      matchedValue: display,
      originalValues: [`${display}（${firstRatio || "比例未披露"}）`, `${display}（${secondRatio || "比例未披露"}）`],
      normalizedValues: [holderName],
      description: commonControlling
        ? `两家企业存在同一控股法人股东：${display}（${firstRatio || "比例未披露"} / ${secondRatio || "比例未披露"}，以页面披露比例为准）`
        : `两家企业存在共同法人股东：${display}（${firstRatio || "比例未披露"} / ${secondRatio || "比例未披露"}）；共同小股东不当然构成控制或违法`,
      ruleId: commonControlling ? "E04" : "E03",
      riskPriority: commonControlling ? "H" : "M",
      evidenceConfidence: "high",
      relationType: commonControlling ? "common_controlling_shareholder" : "common_corporate_shareholder",
      identityStatus: "legal_entity_name",
      asOfPurchaseStatus: "current_only",
      originalText: `${display}：${firstRatio} / ${secondRatio}`,
    });
  }

  for (const [companyName, investment] of firstDirect) {
    if (companyName === secondName) {
      continue;
    }
    if (secondDirect.has(companyName)) {
      const other = secondDirect.get(companyName)!;
      drafts.push({
        kind: "commonInvestment",
        strength: "suspicious",
        riskLevel: "low",
        fieldLabel: "共同对外投资",
        matchedValue: investment.companyName,
        originalValues: [`${first.companyName}→${investment.companyName}（${investment.ratioText ?? "比例未披露"}）`, `${second.companyName}→${other.companyName}（${other.ratioText ?? "比例未披露"}）`],
        normalizedValues: [companyName],
        description: `两家企业共同对外投资第三方企业：${investment.companyName}（${first.companyName}：${investment.ratioText ?? "比例未披露"}；${second.companyName}：${other.ratioText ?? "比例未披露"}）；仅为共同投资线索，不当然构成共同控制`,
        ruleId: "E10",
        riskPriority: "M",
        evidenceConfidence: "high",
        relationType: "common_outbound_investment",
        asOfPurchaseStatus: "current_only",
        originalText: `${investment.companyName}：${investment.ratioText ?? ""} / ${other.ratioText ?? ""}`,
      });
    }
  }

  const groupFirst = first.groupAffiliations ?? [];
  const groupSecond = second.groupAffiliations ?? [];
  for (const left of groupFirst) {
    for (const right of groupSecond) {
      if (left.groupName && right.groupName && compactName(left.groupName) === compactName(right.groupName)) {
        drafts.push(equityDraft(first, second, "E04", `两家企业同属集团：${left.groupName}（母公司：${left.parentName ?? "-"} / ${right.parentName ?? "-"}）`, left.groupName, `同集团：${left.groupName}`, "same_group"));
      }
    }
  }

  const controllerMapFirst = controllerMap(first);
  const controllerMapSecond = controllerMap(second);
  for (const [name, firstEntry] of controllerMapFirst) {
    const secondEntry = controllerMapSecond.get(name);
    if (!secondEntry) {
      continue;
    }
    const bothControllers = firstEntry.hasController && secondEntry.hasController;
    const bothBeneficialOwners = firstEntry.hasBeneficialOwner && secondEntry.hasBeneficialOwner;
    if (bothControllers) {
      drafts.push({
        kind: "commonController",
        strength: "strong",
        riskLevel: "high",
        fieldLabel: "共同实际控制人",
        matchedValue: firstEntry.name,
        originalValues: [firstEntry.roles.join("、"), secondEntry.roles.join("、")],
        normalizedValues: [name],
        description: `两家企业均明确披露相同实际控制人：${firstEntry.name}（${firstEntry.roles.join("、")} / ${secondEntry.roles.join("、")}）；仅以双方页面披露的实际控制人字段为依据，不等同于违法认定`,
        ruleId: "E06",
        riskPriority: "H",
        evidenceConfidence: "high",
        relationType: "common_actual_controller",
        asOfPurchaseStatus: "current_only",
        originalText: `${firstEntry.roles.join("、")} / ${secondEntry.roles.join("、")}`,
      });
    }
    if (bothBeneficialOwners) {
      drafts.push({
        kind: "commonBeneficialOwner",
        strength: "suspicious",
        riskLevel: "low",
        fieldLabel: "共同受益所有人",
        matchedValue: firstEntry.name,
        originalValues: [firstEntry.roles.join("、"), secondEntry.roles.join("、")],
        normalizedValues: [name],
        description: `两家企业均披露相同受益所有人：${firstEntry.name}（${firstEntry.roles.join("、")} / ${secondEntry.roles.join("、")}）；受益所有人不等同于实际控制人，需结合角色与页面披露进一步核实`,
        ruleId: "E07",
        riskPriority: "M",
        evidenceConfidence: "high",
        relationType: "common_beneficial_owner",
        asOfPurchaseStatus: "current_only",
        originalText: `${firstEntry.roles.join("、")} / ${secondEntry.roles.join("、")}`,
      });
    }
  }

  for (const branch of first.branches ?? []) {
    if (compactName(branch.name) === secondName) {
      drafts.push(equityDraft(first, second, "E08", `${branch.name}是${first.companyName}的分支机构（状态：${branch.status ?? "未披露"}）`, branch.name, `${first.companyName} → 分支机构 ${branch.name}`, "branch_relation"));
    }
  }
  for (const branch of second.branches ?? []) {
    if (compactName(branch.name) === firstName) {
      drafts.push(equityDraft(first, second, "E08", `${branch.name}是${second.companyName}的分支机构（状态：${branch.status ?? "未披露"}）`, branch.name, `${second.companyName} → 分支机构 ${branch.name}`, "branch_relation"));
    }
  }

  const firstPartners = new Map((first.partners ?? []).map((item) => [compactName(item.name), item]));
  for (const partner of second.partners ?? []) {
    const key = compactName(partner.name);
    const other = firstPartners.get(key);
    if (!other) {
      continue;
    }
    drafts.push({
      kind: "commonPartner",
      strength: "suspicious",
      riskLevel: "low",
      fieldLabel: "共同合伙人",
      matchedValue: partner.name,
      originalValues: [`${other.role}${other.ratioText ? `（${other.ratioText}）` : ""}`, `${partner.role}${partner.ratioText ? `（${partner.ratioText}）` : ""}`],
      normalizedValues: [key],
      description: `两家企业存在共同合伙人/执行事务合伙人：${partner.name}（${other.role} / ${partner.role}）；仅作关系线索，同一 GP 不当然构成共同控制`,
      ruleId: "E11",
      riskPriority: "M",
      evidenceConfidence: "medium",
      relationType: "common_partner",
      asOfPurchaseStatus: "current_only",
      originalText: `${other.role} / ${partner.role}`,
    });
  }

  return dedupeDrafts(drafts);
}

export function analyzePublicEvents(first: CompanyCapture, second: CompanyCapture): RuleEvidenceDraft[] {
  const drafts: RuleEvidenceDraft[] = [];
  const firstByAnnouncement = new Map<string, BiddingRecord>();
  const firstByCandidate = new Map<string, BiddingRecord>();
  for (const item of first.biddingRecords ?? []) {
    const announcementKey = biddingAnnouncementKey(item);
    if (announcementKey) {
      firstByAnnouncement.set(announcementKey, item);
    }
    const candidateKey = biddingCandidateKey(item);
    if (candidateKey) {
      firstByCandidate.set(candidateKey, item);
    }
  }
  for (const bid of second.biddingRecords ?? []) {
    const announcementKey = biddingAnnouncementKey(bid);
    const candidateKey = biddingCandidateKey(bid);
    const announcementOther = announcementKey ? firstByAnnouncement.get(announcementKey) : undefined;
    const other = announcementOther ?? (candidateKey ? firstByCandidate.get(candidateKey) : undefined);
    if (!other) {
      continue;
    }
    const announcementMatched = Boolean(announcementOther);
    const bothRolesDisclosed = hasDisclosedBiddingRole(other.role) && hasDisclosedBiddingRole(bid.role);
    const confirmed = announcementMatched && bothRolesDisclosed;
    const basis = announcementMatched
      ? other.announcementId && bid.announcementId
        ? `公告ID ${bid.announcementId}`
        : "公告详情页链接一致"
      : "仅标题、招标方、日期相似";
    const roles = `${other.role ?? "未披露"} / ${bid.role ?? "未披露"}`;
    const description = confirmed
      ? `两家企业招投标记录匹配到同一公告标识/详情页（${basis}）：${bid.title}（招标方：${bid.tenderer ?? "未披露"}，公告日期：${bid.date ?? "未披露"}，披露角色：${roles}）；仅表明公开记录中的参与角色线索，不推定为串标或违法`
      : `招投标记录相似候选（${basis}${announcementMatched ? "，但企业角色披露不完整" : "，未核实同一公告 ID/详情页"}）：${bid.title}（招标方：${bid.tenderer ?? "未披露"}，公告日期：${bid.date ?? "未披露"}，披露角色：${roles}）；不能直接认定为同一公告或均为投标人，需人工核对原公告及角色，不推定为串标或违法`;
    drafts.push({
      kind: "commonBidding",
      strength: "suspicious",
      riskLevel: "low",
      fieldLabel: confirmed ? "同一招投标公告（公告标识/详情页匹配）" : "招投标公告相似候选（未核实同一公告）",
      matchedValue: bid.title,
      originalValues: [
        `${other.role ?? "角色未披露"}（${other.date ?? "日期未披露"}）`,
        `${bid.role ?? "角色未披露"}（${bid.date ?? "日期未披露"}）`,
      ],
      normalizedValues: [announcementMatched && announcementKey ? announcementKey : candidateKey],
      description,
      ruleId: "B01",
      riskPriority: confirmed ? "M" : "L",
      identityStatus: confirmed ? "announcement_id_or_detail_url" : "candidate_title_tenderer_date",
      evidenceConfidence: confirmed ? "high" : "low",
      relationType: confirmed ? "same_bidding_announcement" : "bidding_announcement_candidate",
      asOfPurchaseStatus: "unknown",
      originalText: `${biddingRawText(other)} / ${biddingRawText(bid)}`,
      sourceRefs: [
        buildBiddingSourceRef(first, other),
        buildBiddingSourceRef(second, bid),
      ],
    });
  }

  const firstLicenses = new Map((first.administrativeLicenses ?? []).map((item) => [item.certificateNo, item]));
  for (const license of second.administrativeLicenses ?? []) {
    const other = firstLicenses.get(license.certificateNo);
    if (!other || !license.certificateNo) {
      continue;
    }
    drafts.push({
      kind: "commonLicense",
      strength: "suspicious",
      riskLevel: "low",
      fieldLabel: "相同行政许可证书",
      matchedValue: license.certificateNo,
      originalValues: [other.name ?? "", license.name ?? ""],
      normalizedValues: [license.certificateNo],
      description: `两家企业出现相同许可证/证书编号：${license.certificateNo}（${other.name ?? "-"} / ${license.name ?? "-"}），需核实证书主体及是否同一资质`,
      ruleId: "B06",
      riskPriority: "M",
      evidenceConfidence: "medium",
      relationType: "same_license_certificate",
      asOfPurchaseStatus: "unknown",
      originalText: `${licenseRawText(other)} / ${licenseRawText(license)}`,
      sourceRefs: [
        buildLicenseSourceRef(first, other),
        buildLicenseSourceRef(second, license),
      ],
    });
  }

  const firstQualifications = new Map(
    (first.qualificationCertificates ?? [])
      .filter((item) => Boolean(item.certificateNo))
      .map((item) => [item.certificateNo, item]),
  );
  for (const qualification of second.qualificationCertificates ?? []) {
    if (!qualification.certificateNo) {
      continue;
    }
    const other = firstQualifications.get(qualification.certificateNo);
    if (!other) {
      continue;
    }
    drafts.push({
      kind: "commonLicense",
      strength: "suspicious",
      riskLevel: "low",
      fieldLabel: "相同资质/行政许可证书编号",
      matchedValue: qualification.certificateNo,
      originalValues: [other.name ?? "", qualification.name ?? ""],
      normalizedValues: [qualification.certificateNo],
      description: `两家企业出现相同资质/许可证书编号：${qualification.certificateNo}（${other.name ?? "-"} / ${qualification.name ?? "-"}）；请核实证书主体、证书状态、有效期及是否同一资质，不能仅凭编号相同认定共用资质`,
      ruleId: "B06",
      riskPriority: "L",
      identityStatus: "certificate_no_exact",
      evidenceConfidence: "medium",
      relationType: "same_qualification_certificate",
      asOfPurchaseStatus: "unknown",
      originalText: `${qualificationRawText(other)} / ${qualificationRawText(qualification)}`,
      sourceRefs: [
        buildQualificationSourceRef(first, other),
        buildQualificationSourceRef(second, qualification),
      ],
    });
  }

  const recruitmentDraft = analyzeRecruitmentPublicInfo(first, second);
  if (recruitmentDraft) {
    drafts.push(recruitmentDraft);
  }

  return dedupeDrafts(drafts);
}

function analyzeRecruitmentPublicInfo(first: CompanyCapture, second: CompanyCapture): RuleEvidenceDraft | null {
  let best: { score: number; other: RecruitmentRecord; item: RecruitmentRecord; reasons: string[] } | null = null;
  for (const other of first.recruitmentRecords ?? []) {
    for (const item of second.recruitmentRecords ?? []) {
      const reasons: string[] = [];
      let score = 0;
      const firstContacts = recruitmentContactTokens(other);
      const secondContacts = recruitmentContactTokens(item);
      const sharedPhones = firstContacts.phones.filter((phone) => secondContacts.phones.includes(phone));
      const sharedEmails = firstContacts.emails.filter((email) => secondContacts.emails.includes(email));
      if (sharedPhones.length > 0) {
        reasons.push(`招聘信息中联系电话一致（${sharedPhones[0]}）`);
        score += 3;
      }
      if (sharedEmails.length > 0) {
        reasons.push(`招聘信息中邮箱一致（${sharedEmails[0]}）`);
        score += 3;
      }
      const firstLocation = normalizeRecruitmentText(other.location);
      const secondLocation = normalizeRecruitmentText(item.location);
      const locationMatch =
        Boolean(firstLocation) &&
        firstLocation === secondLocation &&
        firstLocation.length >= 4 &&
        !/^(不限|全国|远程|面议|多地|若干|多个)$/.test(firstLocation);
      const positionsSimilar = recruitmentPositionsSimilar(other.position, item.position);
      if (locationMatch && positionsSimilar) {
        reasons.push(`办公地点一致（${item.location}）且招聘职位相同或高度相近（${other.position} / ${item.position}）`);
        score += 2;
      }
      if (score > 0 && (!best || score > best.score)) {
        best = { score, other, item, reasons };
      }
    }
  }
  if (!best) {
    return null;
  }
  const { other, item, reasons } = best;
  return {
    kind: "commonRecruitment",
    strength: "suspicious",
    riskLevel: "low",
    fieldLabel: "招聘信息相似（辅助）",
    matchedValue: item.position,
    originalValues: [recruitmentRawText(other), recruitmentRawText(item)],
    normalizedValues: [`${normalizeRecruitmentText(other.location)}|${normalizeRecruitmentText(other.position)}|${normalizeRecruitmentText(item.position)}`],
    description: `两家企业公开招聘信息存在相似点：${reasons.join("；")}。公开招聘信息相同或相近可能来自共享招聘渠道、办公地或岗位类型，仅作弱辅助线索，需核实实际招聘主体与联系方式，不单独推定关联或违法`,
    ruleId: "B07",
    riskPriority: "L",
    identityStatus: "recruitment_text_similarity",
    evidenceConfidence: "low",
    relationType: "similar_recruitment_posting",
    asOfPurchaseStatus: "unknown",
    originalText: `${recruitmentRawText(other)} / ${recruitmentRawText(item)}`,
    sourceRefs: [
      buildRecruitmentSourceRef(first, other),
      buildRecruitmentSourceRef(second, item),
    ],
  };
}

function normalizeRecruitmentText(value: string | null | undefined): string {
  return (value ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function recruitmentContactTokens(record: RecruitmentRecord): { phones: string[]; emails: string[] } {
  const text = [record.position, record.content, record.rawText].filter(Boolean).join(" ");
  const phones = (text.match(/(?:\+?86[-\s]?)?1[3-9]\d{9}|0\d{2,3}[-\s]?\d{7,8}/g) ?? []).map((value) =>
    value.replace(/\D/g, ""),
  );
  const emails = (text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map((value) => value.toLowerCase());
  return { phones: Array.from(new Set(phones)), emails: Array.from(new Set(emails)) };
}

function recruitmentPositionsSimilar(firstPosition: string, secondPosition: string): boolean {
  const clean = (value: string): string =>
    value
      .normalize("NFKC")
      .replace(/[（(].*?[)）]/g, "")
      .replace(/\s+/g, "")
      .toLowerCase();
  const first = clean(firstPosition);
  const second = clean(secondPosition);
  const generic = /^(普工|操作工|保安|保洁员?|司机|销售|会计|文员|客服|店员|厨师|经理|主管|业务员)$/;
  if (!first || !second || generic.test(first) || generic.test(second)) {
    return false;
  }
  if (first === second) {
    return first.length >= 3;
  }
  const shorter = first.length <= second.length ? first : second;
  const longer = first.length <= second.length ? second : first;
  return shorter.length >= 3 && longer.includes(shorter);
}

function qualificationRawText(item: QualificationCertificate): string {
  return (
    item.rawText ??
    [
      item.certificateNo,
      item.name ?? "证书名称未披露",
      item.certificationType ?? "认证项目未披露",
      item.authority ?? "发证机构未披露",
      item.status ?? "证书状态未披露",
      item.issueDate ?? "发证日期未披露",
      item.validTo ?? "有效期至未披露",
      item.content ?? "内容未披露",
    ].join(" | ")
  );
}

function buildQualificationSourceRef(company: CompanyCapture, item: QualificationCertificate) {
  return {
    companyId: company.id,
    url: company.sourceUrl,
    section: "经营信息-资质证书",
    module: "经营信息-资质证书",
    capturedAt: company.capturedAt,
    rawText: qualificationRawText(item),
    announcementId: null,
    announcementUrl: null,
    historicalYear: yearFromDateText(item.issueDate),
    recordLabel: `${item.certificateNo || "证书编号未披露"}｜${item.name ?? "证书名称未披露"}｜${item.status ?? "状态未披露"}`,
  };
}

function recruitmentRawText(item: RecruitmentRecord): string {
  return (
    item.rawText ??
    [
      item.position,
      item.publishDate ?? "发布日期未披露",
      item.salary ?? "薪资未披露",
      item.experience ?? "经验未披露",
      item.location ?? "办公地点未披露",
      item.content ?? "内容未披露",
    ].join(" | ")
  );
}

function buildRecruitmentSourceRef(company: CompanyCapture, item: RecruitmentRecord) {
  return {
    companyId: company.id,
    url: company.sourceUrl,
    section: "经营信息-招聘信息",
    module: "经营信息-招聘信息",
    capturedAt: company.capturedAt,
    rawText: recruitmentRawText(item),
    announcementId: null,
    announcementUrl: null,
    historicalYear: yearFromDateText(item.publishDate),
    recordLabel: `${item.publishDate ?? "发布日期未披露"}｜${item.position}｜${item.location ?? "办公地点未披露"}`,
  };
}

function biddingAnnouncementKey(item: BiddingRecord): string | null {
  const announcementId = item.announcementId?.trim();
  if (announcementId) {
    const namespaced = announcementId.includes(":") ? announcementId : `bidding:${announcementId}`;
    return `id:${namespaced.toLowerCase()}`;
  }
  if (item.detailUrl) {
    try {
      const parsed = new URL(item.detailUrl);
      if (/(^|\.)riskbird\.com$/i.test(parsed.hostname) && /^\/detail\/bidding\/?$/.test(parsed.pathname)) {
        const id = parsed.searchParams.get("id")?.trim();
        if (id && /^[A-Za-z0-9_-]{4,}$/.test(id)) {
          return `id:bidding:${id.toLowerCase()}`;
        }
      }
    } catch {
      return null;
    }
  }
  return null;
}

function biddingCandidateKey(item: BiddingRecord): string {
  if (!item.title) {
    return "";
  }
  return compactName(`${item.title}|${item.tenderer ?? ""}|${item.date ?? ""}`);
}

function hasDisclosedBiddingRole(role: string | null | undefined): boolean {
  const text = cleanCompact(role ?? "");
  return Boolean(text) && !/^(?:-|—|未披露|未知|暂无)$/.test(text);
}

function biddingRawText(item: BiddingRecord): string {
  return (
    item.rawText ??
    [
      item.title,
      item.role ?? "角色未披露",
      item.tenderer ?? "招标方未披露",
      item.announceType ?? "公告类型未披露",
      item.region ?? "地区未披露",
      item.date ?? "公告日期未披露",
      item.content ?? "内容未披露",
    ].join(" | ")
  );
}

function yearFromDateText(value: string | null | undefined): number | null {
  const matched = (value ?? "").match(/(20\d{2})/);
  return matched ? Number(matched[1]) : null;
}

function buildBiddingSourceRef(company: CompanyCapture, item: BiddingRecord) {
  const announcementUrl = item.detailUrl ?? null;
  return {
    companyId: company.id,
    url: announcementUrl ?? company.sourceUrl,
    section: "经营信息-招投标",
    module: "经营信息-招投标",
    capturedAt: company.capturedAt,
    rawText: biddingRawText(item),
    announcementId: item.announcementId ?? null,
    announcementUrl,
    historicalYear: yearFromDateText(item.date),
    recordLabel: `${item.date ?? "公告日期未披露"}｜角色：${item.role ?? "未披露"}｜${item.title}`,
  };
}

function licenseRawText(item: AdministrativeLicense): string {
  return [
    item.certificateNo,
    item.name ?? "证书名称未披露",
    item.content ?? "许可内容未披露",
    item.authority ?? "许可机关未披露",
    item.validFrom ?? "有效期自未披露",
    item.validTo ?? "有效期至未披露",
  ].join(" | ");
}

function buildLicenseSourceRef(company: CompanyCapture, item: AdministrativeLicense) {
  return {
    companyId: company.id,
    url: company.sourceUrl,
    section: "经营信息-行政许可",
    module: "经营信息-行政许可",
    capturedAt: company.capturedAt,
    rawText: licenseRawText(item),
    announcementId: null,
    announcementUrl: null,
    historicalYear: yearFromDateText(item.validFrom),
    recordLabel: `${item.certificateNo}｜${item.name ?? "证书名称未披露"}`,
  };
}

const COMMON_WEBSITE_HOSTS = new Set([
  "qq.com",
  "wechat.com",
  "weixin.qq.com",
  "taobao.com",
  "tmall.com",
  "jd.com",
  "1688.com",
  "alibaba.com",
  "douyin.com",
  "weibo.com",
  "sohu.com",
  "sina.com.cn",
  "163.com",
  "baidu.com",
  "google.com",
  "riskbird.com",
  "58.com",
  "ganji.com",
]);

function normalizeWebsiteHost(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw || /^(暂无|无|-|—|未披露)$/.test(raw)) {
    return null;
  }
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!host || !host.includes(".") || COMMON_WEBSITE_HOSTS.has(host)) {
      return null;
    }
    return host;
  } catch {
    return null;
  }
}

export function analyzeSharedWebsite(first: CompanyCapture, second: CompanyCapture): RuleEvidenceDraft | null {
  const firstCandidates = websiteCandidates(first);
  const secondCandidates = websiteCandidates(second);
  const firstByHost = new Map(firstCandidates.filter((item) => item.host).map((item) => [item.host!, item]));
  const secondByHost = new Map(secondCandidates.filter((item) => item.host).map((item) => [item.host!, item]));
  for (const [host, firstItem] of firstByHost) {
    const secondItem = secondByHost.get(host);
    if (!secondItem) {
      continue;
    }
    const firstText = firstItem.original || firstItem.record?.rawText || host;
    const secondText = secondItem.original || secondItem.record?.rawText || host;
    const refs = [
      firstItem.record ? buildWebsiteSourceRef(first, firstItem.record) : null,
      secondItem.record ? buildWebsiteSourceRef(second, secondItem.record) : null,
    ].filter((item): item is NonNullable<typeof item> => Boolean(item));
    return {
      kind: "commonWebsite",
      strength: "suspicious",
      riskLevel: "low",
      fieldLabel: "官网/备案域名相同（辅助）",
      matchedValue: host,
      originalValues: [firstText, secondText],
      normalizedValues: [host],
      description: `两家企业页面披露的官网/备案域名一致（${host}）：${first.shortName || first.companyName}「${firstText}」/ ${second.shortName || second.companyName}「${secondText}」；可能为同一品牌或共同宣传主体，也可能共用建站/代运营服务，需核实域名备案和实际运营主体，不单独推定控制或违法`,
      ruleId: "B08",
      riskPriority: "L",
      identityStatus: "website_domain_exact",
      evidenceConfidence: "medium",
      relationType: "same_official_website",
      asOfPurchaseStatus: "current_only",
      originalText: `${firstText} / ${secondText}`,
      sourceRefs: refs.length === 2 ? refs : undefined,
    };
  }
  const firstByIcp = new Map(
    firstCandidates
      .filter((item) => item.record?.icpNumber)
      .map((item) => [item.record!.icpNumber!.replace(/\s+/g, "").toUpperCase(), item]),
  );
  const secondByIcp = new Map(
    secondCandidates
      .filter((item) => item.record?.icpNumber)
      .map((item) => [item.record!.icpNumber!.replace(/\s+/g, "").toUpperCase(), item]),
  );
  for (const [icp, firstItem] of firstByIcp) {
    const secondItem = secondByIcp.get(icp);
    if (!secondItem) {
      continue;
    }
    const firstRecord = firstItem.record!;
    const secondRecord = secondItem.record!;
    return {
      kind: "commonWebsite",
      strength: "suspicious",
      riskLevel: "low",
      fieldLabel: "网站备案/ICP主体相同（辅助）",
      matchedValue: firstRecord.icpNumber!,
      originalValues: [firstRecord.rawText, secondRecord.rawText],
      normalizedValues: [icp],
      description: `两家企业网站备案/ICP 备案号一致（${firstRecord.icpNumber}）：${first.shortName || first.companyName}「${firstRecord.rawText}」/ ${second.shortName || second.companyName}「${secondRecord.rawText}」；可能为同一备案主体、子站点或共同运营，需核实网站实际运营主体和历史变更，不单独推定控制或违法`,
      ruleId: "B08",
      riskPriority: "L",
      identityStatus: "icp_number_exact",
      evidenceConfidence: "medium",
      relationType: "same_website_icp",
      asOfPurchaseStatus: "current_only",
      originalText: `${firstRecord.rawText} / ${secondRecord.rawText}`,
      sourceRefs: [buildWebsiteSourceRef(first, firstRecord), buildWebsiteSourceRef(second, secondRecord)],
    };
  }
  return null;
}

function websiteCandidates(company: CompanyCapture): Array<{
  host: string | null;
  original: string | null;
  record?: import("./types").WebsiteRecord;
}> {
  const list: Array<{ host: string | null; original: string | null; record?: import("./types").WebsiteRecord }> = [];
  if (company.website) {
    list.push({ host: normalizeWebsiteHost(company.website), original: company.website });
  }
  for (const record of company.websiteRecords ?? []) {
    const host = normalizeWebsiteHost(record.domain) ?? normalizeWebsiteHost(record.website);
    list.push({ host, original: record.website || record.domain, record });
  }
  return Array.from(
    new Set(list.map((item) => `${item.host ?? ""}|${item.record?.icpNumber ?? ""}`)),
  ).map((key) => list.find((item) => `${item.host ?? ""}|${item.record?.icpNumber ?? ""}` === key)!);
}

function buildWebsiteSourceRef(company: CompanyCapture, record: import("./types").WebsiteRecord) {
  return {
    companyId: company.id,
    url: company.sourceUrl,
    section: record.sourceSection,
    module: record.sourceSection,
    capturedAt: company.capturedAt,
    rawText: record.rawText,
    source: company.source ?? "riskbird",
  };
}

export function analyzeBusinessScope(first: CompanyCapture, second: CompanyCapture): RuleEvidenceDraft | null {
  const firstTokens = scopeTokens(first.businessScope);
  const secondTokens = scopeTokens(second.businessScope);
  if (firstTokens.size < 3 || secondTokens.size < 3) {
    return null;
  }
  const intersection = Array.from(firstTokens).filter((token) => secondTokens.has(token));
  const union = new Set([...firstTokens, ...secondTokens]);
  const similarity = intersection.length / union.size;
  if (intersection.length < 2 || similarity < 0.6) {
    return null;
  }
  return {
    kind: "commonBusinessScope" as EvidenceKind,
    strength: "suspicious",
    riskLevel: "low",
    fieldLabel: "经营范围相似（辅助）",
    matchedValue: intersection.slice(0, 6).join("、"),
    originalValues: [first.businessScope ?? "", second.businessScope ?? ""],
    normalizedValues: [intersection.slice(0, 12).join("|")],
    description: `两家企业经营范围中的非通用业务文本高度相似（Jaccard ${similarity.toFixed(2)}，共同片段 ${intersection.length} 个、并集 ${union.size} 个）；仅作弱辅助线索，不单独推定关联或违法，需结合采购前是否同步新增及实际经营判断`,
    ruleId: "T02",
    riskPriority: "L",
    evidenceConfidence: "low",
    relationType: "business_scope_similarity",
    identityStatus: "text_similarity",
    asOfPurchaseStatus: "current_only",
    originalText: intersection.slice(0, 8).join("；"),
  };
}

function scopeTokens(scope: string | null | undefined): Set<string> {
  const generic = [
    "一般项目",
    "许可项目",
    "除依法须经批准的项目外",
    "凭营业执照依法自主开展经营活动",
    "依法须经批准的项目",
    "经相关部门批准后方可开展经营活动",
    "具体经营项目以相关部门批准文件或许可证件为准",
  ];
  const tokens = new Set<string>();
  for (const raw of (scope ?? "")
    .normalize("NFKC")
    .split(/[；;，,。、（）()：:\s]+/)) {
    const token = raw.trim();
    if (token.length >= 4 && !generic.some((phrase) => token === phrase || token.includes(phrase))) {
      tokens.add(token);
    }
  }
  return tokens;
}

export function analyzeCommonPersonnelTeam(
  first: CompanyCapture,
  second: CompanyCapture,
): RuleEvidenceDraft | null {
  if (!hasCompleteExecutiveList(first) || !hasCompleteExecutiveList(second)) {
    return null;
  }
  const firstPeople = teamPeople(first);
  const secondPeople = teamPeople(second);
  if (firstPeople.size === 0 || secondPeople.size === 0) {
    return null;
  }
  const sharedKeys = Array.from(firstPeople.keys()).filter((key) => secondPeople.has(key));
  const sharedRatio = sharedKeys.length / Math.min(firstPeople.size, secondPeople.size);
  if (sharedKeys.length < 1 || (sharedKeys.length < 2 && sharedRatio < 0.5)) {
    return null;
  }
  const sharedNames = sharedKeys.map((key) => firstPeople.get(key) ?? secondPeople.get(key) ?? key);
  return {
    kind: "commonPersonnelTeam",
    strength: "suspicious",
    riskLevel: "low",
    fieldLabel: "共同人员比例（辅助）",
    matchedValue: sharedNames.join("、"),
    originalValues: [Array.from(firstPeople.values()).join("、"), Array.from(secondPeople.values()).join("、")],
    normalizedValues: sharedKeys,
    description: `两家企业已采集的法定代表人与高级职员名单中，共同姓名 ${sharedKeys.length} 人（占较小团队 ${(sharedRatio * 100).toFixed(0)}%；${first.shortName || first.companyName} ${firstPeople.size} 人 / ${second.shortName || second.companyName} ${secondPeople.size} 人）：${sharedNames.join("、")}；仅基于已完整采集的人员列表，属团队重合辅助线索，姓名一致仍需人工确定是否同一人`,
    ruleId: "P04",
    riskPriority: "M",
    evidenceConfidence: "medium",
    relationType: "common_personnel_team",
    identityStatus: "name_exact",
    asOfPurchaseStatus: "current_only",
    originalText: sharedNames.join("、"),
  };
}

function hasCompleteExecutiveList(company: CompanyCapture): boolean {
  const status = company.moduleStatus?.executives;
  if (!status || status.state !== "loaded") {
    return false;
  }
  if (status.expected !== null && status.collected < status.expected) {
    return false;
  }
  return !company.missingFields?.includes("executives") && (company.executives ?? []).length > 0;
}

function teamPeople(company: CompanyCapture): Map<string, string> {
  const result = new Map<string, string>();
  const names = [
    company.legalRepresentative ?? "",
    ...(company.executives ?? []).map((person) => person.name),
  ];
  for (const raw of names) {
    const name = cleanCompact(raw);
    if (!name || /(公司|企业|合伙|中心|基金|集团|事务所|银行|研究院|合作社)$/.test(name)) {
      continue;
    }
    result.set(compactName(name), name);
  }
  return result;
}

function cleanCompact(value: string): string {
  return (value ?? "").normalize("NFKC").replace(/\s+/g, "").trim();
}

export function buildPairAssessments(companies: CompanyCapture[], evidence: EvidenceItem[]): PairAssessment[] {
  const assessments: PairAssessment[] = [];
  for (let i = 0; i < companies.length; i += 1) {
    for (let j = i + 1; j < companies.length; j += 1) {
      const first = companies[i];
      const second = companies[j];
      const pairEvidence = evidence.filter((item) => evidenceAppliesToPair(item, first.id, second.id));
      const scored = scoreEvidenceFacts(pairEvidence);
      assessments.push({
        companyIds: [first.id, second.id],
        companyNames: [first.companyName, second.companyName],
        riskLevel: scored.riskLevel,
        strongHits: scored.strongFacts.length,
        suspiciousHits: scored.suspiciousFacts.length,
        highAttention: scored.highAttentionCount,
        evidenceIds: pairEvidence.map((item) => item.id),
      });
    }
  }
  return assessments;
}

export interface CompanyRuleDraft {
  companyIds: [string, string];
  draft: RuleEvidenceDraft;
}

export function analyzeMultiHopEquityPaths(companies: CompanyCapture[]): CompanyRuleDraft[] {
  const byName = new Map<string, number>();
  companies.forEach((company, index) => byName.set(compactName(company.companyName), index));
  const edges = new Map<number, Array<{ to: number; label: string }>>();
  const addEdge = (from: number, to: number, label: string): void => {
    if (from === to) {
      return;
    }
    const list = edges.get(from) ?? [];
    if (!list.some((edge) => edge.to === to)) {
      list.push({ to, label });
      edges.set(from, list);
    }
  };
  companies.forEach((company, index) => {
    for (const investment of company.outboundInvestments ?? []) {
      const target = byName.get(compactName(investment.companyName));
      if (target !== undefined) {
        addEdge(index, target, `对外投资${investment.ratioText ? `（${investment.ratioText}）` : ""}`);
      }
    }
    for (const holder of company.shareholderDetails ?? []) {
      if (holder.entityType !== "legal") {
        continue;
      }
      const owner = byName.get(compactName(holder.name));
      if (owner !== undefined) {
        addEdge(owner, index, `股东${holder.ratioText ? `（${holder.ratioText}）` : ""}`);
      }
    }
  });

  const results: CompanyRuleDraft[] = [];
  for (let i = 0; i < companies.length; i += 1) {
    for (let j = i + 1; j < companies.length; j += 1) {
      const paths: string[] = [];
      const search = (from: number, to: number): void => {
        if (paths.length >= 3) {
          return;
        }
        const nodes = [from];
        const steps: string[] = [];
        const visit = (current: number, visited: Set<number>): void => {
          if (paths.length >= 3 || steps.length >= 4) {
            return;
          }
          for (const edge of edges.get(current) ?? []) {
            if (visited.has(edge.to)) {
              continue;
            }
            const nextSteps = [...steps, edge.label];
            if (edge.to === to) {
              if (nextSteps.length >= 2) {
                const names = [...nodes, edge.to].map((index) => companies[index].shortName || companies[index].companyName);
                paths.push(
                  names
                    .map((name, index) => (nextSteps[index] ? `${name} —${nextSteps[index]}→ ` : name))
                    .join(""),
                );
              }
              continue;
            }
            if (nextSteps.length >= 4) {
              continue;
            }
            visited.add(edge.to);
            nodes.push(edge.to);
            steps.push(edge.label);
            visit(edge.to, visited);
            steps.pop();
            nodes.pop();
            visited.delete(edge.to);
          }
        };
        visit(from, new Set([from]));
      };
      search(i, j);
      search(j, i);
      if (paths.length === 0) {
        continue;
      }
      const uniquePaths = Array.from(new Set(paths));
      results.push({
        companyIds: [companies[i].id, companies[j].id],
        draft: {
          kind: "equityPath",
          strength: "suspicious",
          riskLevel: "low",
          fieldLabel: "多层股权/投资路径",
          matchedValue: `${companies[i].shortName || companies[i].companyName} ↔ ${companies[j].shortName || companies[j].companyName}`,
          originalValues: [uniquePaths.join("；"), ""],
          normalizedValues: [compactName(uniquePaths.join("|"))],
          description: `发现捕获企业间的多层股权/投资路径（共 ${uniquePaths.length} 条）：${uniquePaths.join("；")}；仅依据公示股东/对外投资关系，多层持股乘积不等同实际控制，建议进一步核实控制关系`,
          ruleId: "E05",
          riskPriority: "M",
          evidenceConfidence: "medium",
          relationType: "multi_hop_equity_path",
          identityStatus: "company_name_path",
          asOfPurchaseStatus: "current_only",
          originalText: uniquePaths.join("；"),
        },
      });
    }
  }
  return results;
}

function equityDraft(
  first: CompanyCapture,
  second: CompanyCapture,
  ruleId: string,
  description: string,
  matchedValue: string,
  path: string,
  relationType: string,
): RuleEvidenceDraft {
  const kind: EvidenceKind = ruleId === "E04" ? "commonControl" : ruleId === "E08" ? "branchRelation" : "equityDirect";
  return {
    kind,
    strength: ruleId === "E04" || ruleId === "E01" ? "strong" : "suspicious",
    riskLevel: ruleId === "E04" || ruleId === "E01" ? "high" : "low",
    fieldLabel: ruleId === "E04" ? "集团/控制关系" : ruleId === "E08" ? "分支机构关系" : "直接股权关系",
    matchedValue,
    originalValues: [first.companyName, second.companyName],
    normalizedValues: [compactName(matchedValue)],
    description,
    ruleId,
    riskPriority: ruleId === "E04" || ruleId === "E01" ? "H" : "M",
    evidenceConfidence: "high",
    relationType,
    asOfPurchaseStatus: "current_only",
    originalText: path,
    factKey: ruleId === "E01" ? equityFactKeyFromPath(path) ?? undefined : undefined,
  };
}

function equityFactKeyFromPath(path: string): string | null {
  const [fromRaw, toRaw] = path.split("→");
  if (!fromRaw || !toRaw) {
    return null;
  }
  const normalize = (value: string): string =>
    value
      .replace(/（.*$/, "")
      .replace(/\(.*$/, "")
      .replace(/^分支机构\s*/, "")
      .normalize("NFKC")
      .replace(/\s+/g, "")
      .toLowerCase();
  const from = normalize(fromRaw);
  const to = normalize(toRaw);
  return from && to ? `equity:${from}->${to}` : null;
}

function controllerMap(
  company: CompanyCapture,
): Map<string, { name: string; roles: string[]; hasController: boolean; hasBeneficialOwner: boolean }> {
  const map = new Map<
    string,
    { name: string; roles: string[]; hasController: boolean; hasBeneficialOwner: boolean }
  >();
  for (const controller of company.actualControllers ?? []) {
    const key = compactName(controller.name);
    if (!key) {
      continue;
    }
    const existing = map.get(key) ?? {
      name: controller.name,
      roles: [],
      hasController: false,
      hasBeneficialOwner: false,
    };
    existing.roles.push(controller.sourceSection || "实际控制人");
    existing.hasController = true;
    map.set(key, existing);
  }
  for (const owner of company.beneficialOwners ?? []) {
    const key = compactName(owner.name);
    if (!key) {
      continue;
    }
    const existing = map.get(key) ?? {
      name: owner.name,
      roles: [],
      hasController: false,
      hasBeneficialOwner: false,
    };
    existing.roles.push(`受益所有人${owner.benefitRatio !== null ? `（${owner.benefitRatio}%）` : ""}`);
    existing.hasBeneficialOwner = true;
    map.set(key, existing);
  }
  return map;
}

function compactName(value: string): string {
  return (value ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function dedupeDrafts(drafts: RuleEvidenceDraft[]): RuleEvidenceDraft[] {
  const seen = new Set<string>();
  const results: RuleEvidenceDraft[] = [];
  for (const draft of drafts) {
    const key = `${draft.kind}|${draft.matchedValue}|${draft.originalValues.join("|")}|${draft.originalText ?? ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push(draft);
    }
  }
  return results;
}
