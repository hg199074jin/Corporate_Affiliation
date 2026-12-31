import { compareCompanies } from "../../src/shared/comparator";
import { compareAddresses, isCentralizedAddress, parseAddress } from "../../src/shared/address";
import type { CompanyCapture } from "../../src/shared/types";
import { unrelatedCompany } from "../fixtures/companyData";

function company(id: string, overrides: Partial<CompanyCapture>): CompanyCapture {
  return {
    ...unrelatedCompany,
    id,
    companyName: overrides.companyName ?? id,
    shortName: overrides.shortName ?? id,
    legalRepresentative: `法人${id}`,
    executives: [],
    shareholders: [],
    personnelChanges: [],
    changeRecords: [],
    address: `河南省${id}市${id}路1号`,
    phones: [`1380000${id.slice(-4).padStart(4, "0")}`],
    email: `${id}@example.cn`,
    emails: [`${id}@example.cn`],
    ...overrides,
  };
}

describe("address hierarchy", () => {
  it("distinguishes exact, hierarchy, weak and conflicting addresses", () => {
    const exactA = parseAddress("河南省郑州市金水区花园路88号1号楼2单元301室");
    const exactB = parseAddress("河南省郑州市金水区花园路88号1号楼2单元301室");
    const differentRoom = parseAddress("河南省郑州市金水区花园路88号1号楼2单元302室");
    const differentStreet = parseAddress("河南省郑州市金水区农业路88号1号楼2单元301室");
    const differentCity = parseAddress("河南省洛阳市金水区花园路88号1号楼2单元301室");

    expect(compareAddresses(exactA, exactB).level).toBe("exact");
    expect(compareAddresses(exactA, differentRoom).level).toBe("hierarchy");
    expect(compareAddresses(exactA, differentStreet).level).toBe("none");
    expect(compareAddresses(exactA, differentCity).level).toBe("none");
    expect(isCentralizedAddress("河南省郑州市某集群注册托管地址")).toBe(true);
  });
});

describe("v2 equity, control and public event rules", () => {
  it("emits direct holding, common investment, common controller and public event evidence with rule ids", () => {
    const first = company("companyA", {
      companyName: "甲供应链有限公司",
      shortName: "甲供应链",
      shareholderDetails: [
        { name: "乙商贸有限公司", entityType: "legal", ratio: 60, ratioText: "60.00%", subscribedAmount: "60万元", subscribedDate: null, paidAmount: null, paidDate: null, benefitRatio: 60, sourceSection: "股东信息" },
      ],
      outboundInvestments: [
        { companyName: "共同投资有限公司", legalRepresentative: "某代表", registeredCapital: "100万元", establishmentDate: "2020-01-01", region: "河南", industry: "商务服务", directRatio: 10, totalRatio: 10, ratioText: "10%" },
      ],
      actualControllers: [{ name: "张三", kind: "自然人", benefitRatio: 60, votingRatio: 60, sourceSection: "实际控制人" }],
      biddingRecords: [{ title: "某采购项目中标公告", role: "候选人", tenderer: "某采购人", announceType: "中标公告", region: "河南", date: "2024-04-20", content: "详情" }],
      administrativeLicenses: [{ certificateNo: "LIC-001", name: "某许可证", content: "许可内容", authority: "某机关", validFrom: "2020-01-01", validTo: "2030-01-01" }],
    });
    const second = company("companyB", {
      companyName: "乙商贸有限公司",
      shortName: "乙商贸",
      outboundInvestments: [
        { companyName: "共同投资有限公司", legalRepresentative: "某代表", registeredCapital: "100万元", establishmentDate: "2020-01-01", region: "河南", industry: "商务服务", directRatio: 20, totalRatio: 20, ratioText: "20%" },
      ],
      actualControllers: [{ name: "张三", kind: "自然人", benefitRatio: 55, votingRatio: 55, sourceSection: "实际控制人" }],
      biddingRecords: [{ title: "某采购项目中标公告", role: "候选人", tenderer: "某采购人", announceType: "中标公告", region: "河南", date: "2024-04-20", content: "详情" }],
      administrativeLicenses: [{ certificateNo: "LIC-001", name: "某许可证", content: "许可内容", authority: "某机关", validFrom: "2020-01-01", validTo: "2030-01-01" }],
    });

    const result = compareCompanies([first, second], 5000);
    expect(result.evidence.find((item) => item.kind === "equityDirect")?.ruleId).toBe("E01");
    expect(result.evidence.find((item) => item.kind === "commonInvestment")?.ruleId).toBe("E10");
    expect(result.evidence.find((item) => item.kind === "commonController")?.ruleId).toBe("E06");
    expect(result.evidence.find((item) => item.kind === "commonBidding")?.ruleId).toBe("B01");
    expect(result.evidence.find((item) => item.kind === "commonLicense")?.ruleId).toBe("B06");
    expect(result.pairAssessments).toHaveLength(1);
    expect(result.pairAssessments?.[0].riskLevel).not.toBe("none");
    expect(result.evidence.every((item) => item.ruleVersion === "2.0" && item.sourceRefs?.length)).toBe(true);
  });

  it("calculates per-pair risk independently instead of aggregating unrelated pairs", () => {
    const first = company("companyA", { companyName: "甲公司", phones: ["13800004001"] });
    const second = company("companyB", { companyName: "乙公司", phones: ["13800004001"] });
    const third = company("companyC", {
      companyName: "丙公司",
      phones: ["13800004003"],
      email: "c@third-domain.cn",
      emails: ["c@third-domain.cn"],
      address: "广东省深圳市南山区科技路9号",
    });

    const result = compareCompanies([first, second, third], 6000);
    const pairAB = result.pairAssessments?.find((pair) => pair.companyIds.includes("companyA") && pair.companyIds.includes("companyB"));
    const pairAC = result.pairAssessments?.find((pair) => pair.companyIds.includes("companyA") && pair.companyIds.includes("companyC"));

    expect(pairAB?.riskLevel).toBe("medium");
    expect(pairAC?.riskLevel).toBe("none");
  });

  it("detects a multi-hop investment path between captured companies", () => {
    const a = company("companyA", {
      companyName: "甲投资有限公司",
      shortName: "甲投资",
      outboundInvestments: [
        { companyName: "乙实业有限公司", legalRepresentative: "代表", registeredCapital: "500万元", establishmentDate: "2019-01-01", region: "河南", industry: "制造业", directRatio: 40, totalRatio: 40, ratioText: "40%" },
      ],
    });
    const b = company("companyB", {
      companyName: "乙实业有限公司",
      shortName: "乙实业",
      outboundInvestments: [
        { companyName: "丙科技有限公司", legalRepresentative: "代表", registeredCapital: "300万元", establishmentDate: "2020-01-01", region: "河南", industry: "科技", directRatio: 60, totalRatio: 60, ratioText: "60%" },
      ],
    });
    const c = company("companyC", { companyName: "丙科技有限公司", shortName: "丙科技" });

    const result = compareCompanies([a, b, c], 7000);
    const path = result.evidence.find((item) => item.kind === "equityPath" && item.companyIds.includes("companyA") && item.companyIds.includes("companyC"));

    expect(path).toBeDefined();
    expect(path?.ruleId).toBe("E05");
    expect(path?.description).toContain("多层股权/投资路径");
    expect(path?.description).toContain("甲投资");
    expect(path?.description).toContain("乙实业");
    expect(path?.description).toContain("丙科技");
  });

  it("matches a registered address against another company's communication/business address as A02", () => {
    const address = "河南省郑州市金水区花园路88号1号楼2单元301室";
    const a = company("companyA", { companyName: "甲公司", address });
    const b = company("companyB", {
      companyName: "乙公司",
      address: "河南省洛阳市涧西区另一条路7号",
      addressRecords: [{ address, kind: "communication", date: null, sourceSection: "工商信息-通信地址" }],
    });

    const result = compareCompanies([a, b], 8000);
    const crossField = result.evidence.find((item) => item.kind === "historicalAddress" && item.fieldLabel === "跨字段地址");

    expect(crossField).toBeDefined();
    expect(crossField?.ruleId).toBe("A02");
    expect(crossField?.description).toContain("通信地址");
  });

  it("flags highly similar non-generic business scopes as weak T02 evidence", () => {
    const sharedScope =
      "一般项目：供应链管理服务；企业管理咨询；市场营销策划；普通货物仓储服务；装卸搬运；国内货物运输代理。（除依法须经批准的项目外，凭营业执照依法自主开展经营活动）";
    const a = company("companyA", {
      companyName: "甲供应链有限公司",
      businessScope: sharedScope,
      email: "a@scope-a.cn",
      emails: ["a@scope-a.cn"],
    });
    const b = company("companyB", {
      companyName: "乙物流有限公司",
      businessScope: sharedScope.replace("国内货物运输代理", "国际货物运输代理"),
      email: "b@scope-b.cn",
      emails: ["b@scope-b.cn"],
    });

    const result = compareCompanies([a, b], 8500);
    const hit = result.evidence.find((item) => item.kind === "commonBusinessScope");

    expect(hit).toMatchObject({ strength: "suspicious", ruleId: "T02" });
    expect(hit?.description).toContain("Jaccard");
    expect(hit?.description).toContain("弱辅助");
  });

  it("emits common beneficial owner, branch relation and common partner clues with expected rule ids", () => {
    const beneficialOwner = {
      name: "王五",
      benefitType: "直接或间接股东",
      benefitRatio: 30,
      roleType: "董事",
      identification: "持股25%以上",
      sourceSection: "受益所有人",
    };
    const a = company("companyA", {
      companyName: "甲合作有限公司",
      beneficialOwners: [beneficialOwner],
      branches: [{ name: "乙分支机构", manager: "赵六", establishmentDate: "2020-01-01", status: "在营" }],
      partners: [{ name: "某合伙企业", role: "执行事务合伙人", ratioText: "50%" }],
    });
    const b = company("companyB", {
      companyName: "乙分支机构",
      beneficialOwners: [beneficialOwner],
      partners: [{ name: "某合伙企业", role: "有限合伙人", ratioText: "20%" }],
    });

    const result = compareCompanies([a, b], 8600);

    expect(result.evidence.find((item) => item.kind === "commonBeneficialOwner")?.ruleId).toBe("E07");
    expect(result.evidence.find((item) => item.kind === "branchRelation")?.ruleId).toBe("E08");
    const partner = result.evidence.find((item) => item.kind === "commonPartner");
    expect(partner?.ruleId).toBe("E11");
    expect(partner?.description).toContain("不当然构成共同控制");
  });

  it("emits P04 common personnel team ratio only when both executive lists are complete", () => {
    const a = company("companyA", {
      companyName: "甲合作有限公司",
      legalRepresentative: "张一",
      executives: [
        { name: "张一", role: "董事长" },
        { name: "李二", role: "财务负责人" },
      ],
      moduleStatus: {
        executives: { state: "loaded", expected: 2, collected: 2, pages: 1, visitedPages: 1 },
      },
    });
    const b = company("companyB", {
      companyName: "乙合作有限公司",
      legalRepresentative: "王三",
      executives: [
        { name: "王三", role: "董事长" },
        { name: "李二", role: "监事" },
        { name: "赵四", role: "董事" },
      ],
      moduleStatus: {
        executives: { state: "loaded", expected: 3, collected: 3, pages: 1, visitedPages: 1 },
      },
    });
    const result = compareCompanies([a, b], 8700);
    const hit = result.evidence.find((item) => item.kind === "commonPersonnelTeam");

    expect(hit?.ruleId).toBe("P04");
    expect(hit?.description).toContain("共同姓名 1 人");
    expect(hit?.description).toContain("50%");

    const incomplete = compareCompanies([a, { ...b, missingFields: ["executives"] }], 8701);
    expect(incomplete.evidence.some((item) => item.kind === "commonPersonnelTeam")).toBe(false);
    const partial = compareCompanies(
      [
        a,
        {
          ...b,
          moduleStatus: {
            executives: { state: "partial", expected: 22, collected: 10, pages: 3, visitedPages: 1, retryable: true },
          },
        },
      ],
      8702,
    );
    expect(partial.evidence.some((item) => item.kind === "commonPersonnelTeam")).toBe(false);
    const legacyUnverified = compareCompanies([a, { ...b, moduleStatus: undefined }], 8703);
    expect(legacyUnverified.evidence.some((item) => item.kind === "commonPersonnelTeam")).toBe(false);
  });

  it("keeps title/tenderer/date bidding matches as explicit candidates without asserting the same announcement", () => {
    const first = company("companyA", {
      companyName: "甲公司",
      biddingRecords: [
        {
          title: "某采购项目公告",
          role: "投标方",
          tenderer: "某采购人",
          announceType: "中标公告",
          region: "河南",
          date: "2024-04-20",
          content: "详情",
          rawText: "某采购项目公告 | 投标方 | 某采购人 | 2024-04-20",
        },
      ],
    });
    const second = company("companyB", {
      companyName: "乙公司",
      biddingRecords: [
        {
          title: "某采购项目公告",
          role: "投标方",
          tenderer: "某采购人",
          announceType: "中标公告",
          region: "河南",
          date: "2024-04-20",
          content: "详情",
          rawText: "某采购项目公告 | 投标方 | 某采购人 | 2024-04-20",
        },
      ],
    });
    const result = compareCompanies([first, second], 8800);
    const hit = result.evidence.find((item) => item.kind === "commonBidding");

    expect(hit?.ruleId).toBe("B01");
    expect(hit?.fieldLabel).toContain("候选");
    expect(hit?.description).toContain("相似候选");
    expect(hit?.description).toContain("未核实同一公告");
    expect(hit?.description).toContain("不能直接认定为同一公告或均为投标人");
    expect(hit?.relationType).toBe("bidding_announcement_candidate");
    expect(hit?.evidenceConfidence).toBe("low");
    expect(hit?.sourceRefs).toHaveLength(2);
    expect(hit?.sourceRefs?.every((ref) => ref.module === "经营信息-招投标")).toBe(true);
    expect(hit?.sourceRefs?.every((ref) => ref.announcementId === null && ref.announcementUrl === null)).toBe(true);
    expect(hit?.sourceRefs?.[0].url).toBe(first.sourceUrl);
    expect(hit?.sourceRefs?.[0].rawText).toContain("2024-04-20");
    expect(hit?.sourceRefs?.[0].historicalYear).toBe(2024);
  });

  it("promotes bidding evidence only with matching real announcement id/detail URL and disclosed roles", () => {
    const detailUrl = "https://www.riskbird.com/detail/bidding?id=ABC123&orderNo=WEB202612301035108633407";
    const bid = {
      title: "某采购项目公告",
      role: "投标方",
      tenderer: "某采购人",
      announceType: "中标公告",
      region: "河南",
      date: "2024-04-20",
      content: "详情",
      announcementId: "bidding:ABC123",
      detailUrl,
      rawText: "原始记录：某采购项目公告 | 投标方 | 某采购人 | 2024-04-20",
    };
    const first = company("companyA", { companyName: "甲公司", biddingRecords: [bid] });
    const second = company("companyB", { companyName: "乙公司", biddingRecords: [bid] });
    const confirmed = compareCompanies([first, second], 8801).evidence.find(
      (item) => item.kind === "commonBidding",
    );

    expect(confirmed?.fieldLabel).toContain("同一招投标公告");
    expect(confirmed?.description).toContain("公告ID bidding:ABC123");
    expect(confirmed?.description).toContain("披露角色");
    expect(confirmed?.relationType).toBe("same_bidding_announcement");
    expect(confirmed?.evidenceConfidence).toBe("high");
    expect(confirmed?.sourceRefs?.[0]).toMatchObject({
      module: "经营信息-招投标",
      url: detailUrl,
      announcementId: "bidding:ABC123",
      announcementUrl: detailUrl,
      historicalYear: 2024,
      rawText: bid.rawText,
    });

    const missingRole = { ...bid, role: null };
    const candidate = compareCompanies(
      [
        company("companyA", { companyName: "甲公司", biddingRecords: [missingRole] }),
        company("companyB", { companyName: "乙公司", biddingRecords: [missingRole] }),
      ],
      8802,
    ).evidence.find((item) => item.kind === "commonBidding");

    expect(candidate?.fieldLabel).toContain("候选");
    expect(candidate?.description).toContain("企业角色披露不完整");
    expect(candidate?.evidenceConfidence).toBe("low");
    expect(candidate?.relationType).toBe("bidding_announcement_candidate");

    const differentAnnouncement = compareCompanies(
      [
        company("companyA", {
          companyName: "甲公司",
          biddingRecords: [{ ...bid, announcementId: "bidding:OTHER1" }],
        }),
        company("companyB", {
          companyName: "乙公司",
          biddingRecords: [{ ...bid, announcementId: "bidding:OTHER2" }],
        }),
      ],
      8803,
    ).evidence.find((item) => item.kind === "commonBidding");
    expect(differentAnnouncement?.fieldLabel).toContain("候选");
    expect(differentAnnouncement?.evidenceConfidence).toBe("low");

    const sharedCompanyLinkOnly = compareCompanies(
      [
        company("companyA", {
          companyName: "甲公司",
          biddingRecords: [
            {
              ...bid,
              announcementId: null,
              detailUrl: "https://www.riskbird.com/ent/tenderer.html?entid=sameTenderer",
              title: "不同公告标题甲",
            },
          ],
        }),
        company("companyB", {
          companyName: "乙公司",
          biddingRecords: [
            {
              ...bid,
              announcementId: null,
              detailUrl: "https://www.riskbird.com/ent/tenderer.html?entid=sameTenderer",
              title: "不同公告标题乙",
            },
          ],
        }),
      ],
      8804,
    ).evidence.find((item) => item.kind === "commonBidding");
    expect(sharedCompanyLinkOnly).toBeUndefined();
  });

  it("detects the same qualification certificate number and similar recruitment postings as weak clues", () => {
    const qualification = {
      certificateNo: "CERT-001",
      name: "食品生产资质",
      certificationType: "管理体系",
      authority: "某认证机构",
      status: "有效",
      issueDate: "2024-01-01",
      validTo: "2027-01-01",
      content: "认证范围",
      rawText: "原始资质记录 | CERT-001",
    };
    const recruitment = {
      position: "高级食品研发工程师",
      publishDate: "2024-05-01",
      salary: "面议",
      experience: "3年",
      location: "河南省漯河市经济技术开发区",
      content: "联系电话 13800001234",
      rawText: "原始招聘记录 | 高级食品研发工程师 | 13800001234",
    };
    const first = company("companyA", {
      companyName: "甲公司",
      qualificationCertificates: [qualification],
      recruitmentRecords: [recruitment],
    });
    const second = company("companyB", {
      companyName: "乙公司",
      qualificationCertificates: [qualification],
      recruitmentRecords: [{ ...recruitment, publishDate: "2024-05-10" }],
    });
    const result = compareCompanies([first, second], 8900);
    const qualificationHit = result.evidence.find(
      (item) => item.kind === "commonLicense" && item.ruleId === "B06",
    );
    const recruitmentHit = result.evidence.find((item) => item.kind === "commonRecruitment");

    expect(qualificationHit?.fieldLabel).toContain("相同资质/行政许可证书编号");
    expect(qualificationHit?.description).toContain("证书主体");
    expect(qualificationHit?.sourceRefs?.[0]).toMatchObject({
      module: "经营信息-资质证书",
      rawText: qualification.rawText,
      historicalYear: 2024,
    });
    expect(recruitmentHit?.ruleId).toBe("B07");
    expect(recruitmentHit?.strength).toBe("suspicious");
    expect(recruitmentHit?.description).toContain("招聘信息中联系电话一致");
    expect(recruitmentHit?.description).toContain("办公地点一致");
    expect(recruitmentHit?.sourceRefs?.[0]).toMatchObject({
      module: "经营信息-招聘信息",
      rawText: recruitment.rawText,
      historicalYear: 2024,
    });

    const generic = company("companyA", {
      companyName: "甲公司",
      recruitmentRecords: [
        { ...recruitment, position: "普工", content: "无联系方式", rawText: "普工 | 河南省漯河市经济技术开发区" },
      ],
    });
    const genericOther = company("companyB", {
      companyName: "乙公司",
      recruitmentRecords: [
        { ...recruitment, position: "普工", content: "无联系方式", rawText: "普工 | 河南省漯河市经济技术开发区" },
      ],
    });
    expect(
      compareCompanies([generic, genericOther], 8901).evidence.some((item) => item.kind === "commonRecruitment"),
    ).toBe(false);
  });

  it("flags the same official website domain as a weak B08 clue but ignores platform websites", () => {
    const first = company("companyA", {
      companyName: "官网甲公司",
      website: "https://www.shared-brand.example.cn/about",
    });
    const second = company("companyB", {
      companyName: "官网乙公司",
      website: "http://shared-brand.example.cn",
    });
    const result = compareCompanies([first, second], 9000);
    const hit = result.evidence.find((item) => item.kind === "commonWebsite");

    expect(hit?.ruleId).toBe("B08");
    expect(hit?.strength).toBe("suspicious");
    expect(hit?.matchedValue).toBe("shared-brand.example.cn");
    expect(hit?.description).toContain("需核实域名备案和实际运营主体");

    const platform = compareCompanies(
      [
        company("companyA", { companyName: "平台甲公司", website: "https://weibo.com/company-a" }),
        company("companyB", { companyName: "平台乙公司", website: "https://weibo.com/company-b" }),
      ],
      9001,
    );
    expect(platform.evidence.some((item) => item.kind === "commonWebsite")).toBe(false);
  });

  it("requires actual-controller evidence on both sides for E06 and keeps cross-role same-name as P02 only", () => {
    const actual = {
      name: "张三",
      kind: "自然人",
      benefitRatio: 60,
      votingRatio: 60,
      sourceSection: "实际控制人",
    };
    const beneficial = {
      name: "张三",
      benefitType: "直接或间接股东",
      benefitRatio: 60,
      roleType: "董事",
      identification: "持股25%以上",
      sourceSection: "受益所有人",
    };
    const controllerSide = company("companyA", {
      companyName: "实控甲公司",
      legalRepresentative: "法人甲",
      phones: ["13800001001"],
      email: "controller@example.cn",
      emails: ["controller@example.cn"],
      actualControllers: [actual],
      beneficialOwners: [],
    });
    const beneficiarySide = company("companyB", {
      companyName: "受益乙公司",
      legalRepresentative: "法人乙",
      phones: ["13800001002"],
      email: "beneficiary@example.cn",
      emails: ["beneficiary@example.cn"],
      actualControllers: [],
      beneficialOwners: [beneficial],
      moduleStatus: {
        actualControllers: { state: "timeout", expected: null, collected: 0, retryable: true },
      },
    });
    const crossRole = compareCompanies([controllerSide, beneficiarySide], 9100);
    expect(crossRole.evidence.some((item) => item.kind === "commonController")).toBe(false);
    expect(crossRole.evidence.some((item) => item.kind === "commonBeneficialOwner")).toBe(false);
    const sameName = crossRole.evidence.find(
      (item) => item.kind === "samePersonName" && item.matchedValue === "张三",
    );
    expect(sameName?.strength).toBe("strong");
    expect(sameName?.description).toContain("实际控制人");
    expect(sameName?.description).toContain("受益所有人");

    const bothControllers = compareCompanies(
      [
        controllerSide,
        company("companyB", {
          companyName: "实控乙公司",
          legalRepresentative: "法人乙",
          actualControllers: [actual],
          beneficialOwners: [],
        }),
      ],
      9101,
    );
    expect(bothControllers.evidence.find((item) => item.kind === "commonController")?.ruleId).toBe("E06");
    expect(bothControllers.evidence.some((item) => item.kind === "commonBeneficialOwner")).toBe(false);

    const bothBeneficial = compareCompanies(
      [
        company("companyA", {
          companyName: "受益甲公司",
          legalRepresentative: "法人甲",
          actualControllers: [],
          beneficialOwners: [beneficial],
        }),
        beneficiarySide,
      ],
      9102,
    );
    expect(bothBeneficial.evidence.find((item) => item.kind === "commonBeneficialOwner")?.ruleId).toBe("E07");
    expect(bothBeneficial.evidence.some((item) => item.kind === "commonController")).toBe(false);

    const bothRoles = compareCompanies(
      [
        company("companyA", {
          companyName: "双角色甲公司",
          legalRepresentative: "法人甲",
          phones: ["13800001003"],
          email: "both-a@both-a-domain.cn",
          emails: ["both-a@both-a-domain.cn"],
          actualControllers: [actual],
          beneficialOwners: [beneficial],
        }),
        company("companyB", {
          companyName: "双角色乙公司",
          legalRepresentative: "法人乙",
          phones: ["13800001004"],
          email: "both-b@both-b-domain.cn",
          emails: ["both-b@both-b-domain.cn"],
          actualControllers: [actual],
          beneficialOwners: [beneficial],
        }),
      ],
      9103,
    );
    expect(bothRoles.evidence.some((item) => item.kind === "commonController")).toBe(true);
    expect(bothRoles.evidence.some((item) => item.kind === "commonBeneficialOwner")).toBe(true);
    expect(bothRoles.pairAssessments?.[0].strongHits).toBe(1);
    expect(bothRoles.pairAssessments?.[0].suspiciousHits).toBe(0);
  });

  it("does not turn historical business-scope text into A04 while still matching a real historical address", () => {
    const scopeText = "供应链管理；企业管理咨询；市场营销策划；道路普通货物运输";
    const realAddress = "河南省郑州市金水区花园路88号";
    const first = company("companyA", {
      companyName: "历史地址甲公司",
      address: "河南省甲市甲区甲路1号",
      addressRecords: [
        { address: scopeText, kind: "historical", date: "2024-01-01", sourceSection: "变更信息-公司住所变更-变更前" },
        { address: realAddress, kind: "historical", date: "2020-01-01", sourceSection: "变更信息-公司住所变更-变更前" },
      ],
    });
    const second = company("companyB", {
      companyName: "历史地址乙公司",
      address: "河南省乙市乙区乙路2号",
      addressRecords: [
        { address: scopeText, kind: "historical", date: "2024-01-01", sourceSection: "变更信息-公司住所变更-变更前" },
        { address: realAddress, kind: "historical", date: "2020-01-01", sourceSection: "变更信息-公司住所变更-变更前" },
      ],
    });
    const result = compareCompanies([first, second], 9110);
    const historicalHits = result.evidence.filter((item) => item.kind === "historicalAddress");

    expect(historicalHits.some((item) => item.description.includes("供应链管理"))).toBe(false);
    expect(historicalHits.some((item) => item.description.includes("花园路88号"))).toBe(true);
    expect(historicalHits.every((item) => item.ruleId === "A04")).toBe(true);
  });
});
