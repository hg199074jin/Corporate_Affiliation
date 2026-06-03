import {
  extractEmailDomain,
  getPhoneTail,
  makeCompanyShortName,
  normalizeAddressTokens,
  normalizeEmail,
  normalizePersonName,
  normalizePhone,
  normalizePhoneList,
} from "../../src/shared/normalize";

describe("normalization utilities", () => {
  it("normalizes person names for exact matching", () => {
    expect(normalizePersonName(" 陈 明 ")).toBe("陈明");
    expect(normalizePersonName("Wang  Wei")).toBe("wangwei");
    expect(normalizePersonName(null)).toBe("");
  });

  it("normalizes phone numbers while preserving masks", () => {
    expect(normalizePhone("+86 0371-6 123-4568")).toBe("037161234568");
    expect(normalizePhone(" 0371-6******8 ")).toBe("03716******8");
    expect(normalizePhone("(021) 5896-1234")).toBe("02158961234");
    expect(normalizePhone(null)).toBe("");
  });

  it("normalizes phone lists with trimming, de-duplication, and empty filtering", () => {
    expect(normalizePhoneList(["0371-6******8", " 0371-8******6 "])).toEqual([
      "03716******8",
      "03718******6",
    ]);
    expect(normalizePhoneList(["021-5896-1234", "02158961234", "", "   "])).toEqual([
      "02158961234",
    ]);
  });

  it("extracts comparable phone tails only when enough visible digits exist", () => {
    expect(getPhoneTail("0371-6123-4568")).toBe("4568");
    expect(getPhoneTail("138****8000")).toBe("8000");
    expect(getPhoneTail("0371-6******8")).toBe("");
  });

  it("normalizes emails and extracts domains", () => {
    expect(normalizeEmail(" Contact@YunHeData.CN ")).toBe("contact@yunhedata.cn");
    expect(normalizeEmail("not an email")).toBe("");
    expect(extractEmailDomain("finance@JinRuiTrade.cn")).toBe("jinruitrade.cn");
    expect(extractEmailDomain(null)).toBe("");
  });

  it("normalizes address tokens for similarity checks", () => {
    expect(normalizeAddressTokens("上海市浦东新区张江高科技园区科苑路88号6幢401室")).toEqual([
      "张江",
      "高科技",
      "园区",
      "科苑路",
      "88号",
      "6幢",
      "401室",
    ]);
  });

  it("builds short company names by dropping region, industry, and legal suffixes", () => {
    expect(makeCompanyShortName("上海云合数据科技有限公司")).toBe("云合数据");
    expect(makeCompanyShortName("苏州锦瑞贸易有限公司")).toBe("锦瑞贸易");
    expect(makeCompanyShortName("北京兰亭文化传播有限公司")).toBe("兰亭文化");
  });
});
