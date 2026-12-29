import { JSDOM } from "jsdom";
import { vi } from "vitest";
import { activateRiskbirdBasicTab, collectRiskbirdBusinessInfo, extractRiskbirdV2Fields } from "../../src/content/riskbirdV2Extractor";

describe("riskbird V2 module extraction", () => {
  it("extracts structured shareholders, controllers, equity, branches, groups and public event tables", () => {
    const dom = new JSDOM(`
      <table class="xs-descriptions-box"><tbody>
        <tr><th>统一社会信用代码</th><td>91110000TEST00001X复制</td></tr>
        <tr><th>企业类型</th><td>有限责任公司（自然人投资或控股）复制</td></tr>
        <tr><th>注册资本</th><td>1000万元人民币复制</td></tr>
        <tr><th>经营范围</th><td>一般项目：供应链管理服务；企业管理咨询；市场营销策划复制</td></tr>
        <tr><th>曾用名</th><td>甲公司（曾用名）</td></tr>
        <tr><th>通信地址</th><td>河南省郑州市金水区通信路9号</td></tr>
        <tr><th>经营场所</th><td>河南省郑州市金水区经营路10号</td></tr>
      </tbody></table>
      <table><thead><tr><th>序号</th><th>股东名称</th><th>认缴出资比例</th><th>认缴出资额(万元)</th><th>认缴出资日期</th><th>最终受益股份</th></tr></thead>
        <tbody><tr><td>1</td><td><a href="/person/x.html?personName=张三">张三</a></td><td>60.00%</td><td>600</td><td>2020-01-01</td><td>60.00%</td></tr>
        <tr><td>2</td><td>某某投资有限公司</td><td>40.00%</td><td>400</td><td>2020-01-01</td><td>40.00%</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>实际控制人名称</th><th>实控人类型</th><th>最终受益股份</th><th>表决权比例</th></tr></thead>
        <tbody><tr><td>1</td><td><div class="xs-ent-logo-box">张</div><span>张三</span></td><td>自然人</td><td>60.00%</td><td>60.00%</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>受益所有人名称</th><th>受益类型</th><th>最终受益股份</th><th>任职类型</th><th>识别方式</th></tr></thead>
        <tbody><tr><td>1</td><td>张三</td><td>直接或间接股东</td><td>60.00%</td><td>董事</td><td>持股25%以上</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>受益股东名称</th><th>受益股东类型</th><th>最终受益股份</th><th>股权链</th><th>内容</th></tr></thead>
        <tbody><tr><td>1</td><td>某某投资有限公司</td><td>机构股东</td><td>40%</td><td>1条</td><td>详情</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>被投资企业</th><th>法定代表人</th><th>注册资本</th><th>成立日期</th><th>地区</th><th>行业</th><th>直接投资</th><th>持股合计</th></tr></thead>
        <tbody><tr><td>1</td><td>被投资有限公司</td><td>李四</td><td>500万元</td><td>2021-05-01</td><td>河南</td><td>商务服务</td><td>30%</td><td>30%</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>分支机构名称</th><th>负责人</th><th>成立日期</th><th>状态</th></tr></thead>
        <tbody><tr><td>1</td><td>某公司第一分公司</td><td>王五</td><td>2022-01-01</td><td>在营</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>集团名称</th><th>母公司</th><th>实际控制人</th><th>核心成员</th><th>外围成员</th><th>集团成员</th></tr></thead>
        <tbody><tr><td>1</td><td>某集团</td><td>母公司有限公司</td><td>张三</td><td>2</td><td>5</td><td>详情</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>公告标题</th><th>企业角色</th><th>招标方</th><th>公告类型</th><th>项目预算</th><th>地区</th><th>公告日期</th><th>内容</th></tr></thead>
        <tbody><tr><td>1</td><td>某采购项目公告</td><td>候选人</td><td>某采购人</td><td>中标公告</td><td>100万元</td><td>河南</td><td>2024-04-01</td><td>详情</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>许可文件编号/证书编号</th><th>许可文件名称</th><th>许可内容</th><th>许可机关</th><th>有效期自</th><th>有效期至</th><th>内容</th></tr></thead>
        <tbody><tr><td>1</td><td>LIC-001</td><td>某许可证</td><td>许可内容</td><td>某机关</td><td>2020-01-01</td><td>2030-01-01</td><td>详情</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>客户名称</th><th>经营状态</th><th>合作次数</th><th>合作金额（万元）</th><th>合作日期</th><th>数据来源</th><th>所有合作</th></tr></thead>
        <tbody><tr><td>1</td><td>某客户</td><td>在营</td><td>3</td><td>50</td><td>2024-01-01</td><td>公告</td><td>详情</td></tr></tbody></table>
      <a href="/detail/annualReport/eX?arCheYear=2024">2024年度报告 2025-03-01</a>
    `, { url: "https://www.riskbird.com/ent/test.html?entid=test" });
    const document = dom.window.document;
    const fields = extractRiskbirdV2Fields(
      document,
      document.body.textContent ?? "",
      "河南省郑州市金水区某路1号",
      [{ date: "2024-06-01", item: "公司住所变更", before: "河南省郑州市金水区旧路1号", after: "河南省郑州市金水区某路1号" }],
    );

    expect(fields.creditCode).toBe("91110000TEST00001X");
    expect(fields.companyType).toContain("有限责任公司");
    expect(fields.registeredCapital).toContain("1000万元");
    expect(fields.businessScope).toContain("供应链管理服务");
    expect(fields.shareholderDetails).toHaveLength(2);
    expect(fields.shareholderDetails?.[0]).toMatchObject({ name: "张三", entityType: "natural", ratio: 60 });
    expect(fields.shareholderDetails?.[1]).toMatchObject({ name: "某某投资有限公司", entityType: "legal", ratio: 40 });
    expect(fields.actualControllers?.[0]).toMatchObject({ name: "张三", benefitRatio: 60, votingRatio: 60 });
    expect(fields.beneficialOwners?.[0]).toMatchObject({ name: "张三", benefitRatio: 60 });
    expect(fields.beneficialShareholders?.[0]).toMatchObject({ name: "某某投资有限公司", benefitRatio: 40 });
    expect(fields.outboundInvestments?.[0]).toMatchObject({ companyName: "被投资有限公司", directRatio: 30 });
    expect(fields.branches?.[0]).toMatchObject({ name: "某公司第一分公司", manager: "王五", status: "在营" });
    expect(fields.groupAffiliations?.[0]).toMatchObject({ groupName: "某集团", parentName: "母公司有限公司" });
    expect(fields.biddingRecords?.[0]).toMatchObject({ title: "某采购项目公告", role: "候选人", tenderer: "某采购人" });
    expect(fields.administrativeLicenses?.[0]).toMatchObject({ certificateNo: "LIC-001", name: "某许可证" });
    expect(fields.customers?.[0]).toMatchObject({ customerName: "某客户", cooperationCount: 3 });
    expect(fields.annualReportLinks?.[0]).toMatchObject({ year: 2024, publishDate: "2025-03-01" });
    expect(fields.addressRecords?.some((item) => item.kind === "historical")).toBe(true);
    expect(fields.addressRecords?.some((item) => item.kind === "communication" && item.address.includes("通信路9号"))).toBe(true);
    expect(fields.addressRecords?.some((item) => item.kind === "business" && item.address.includes("经营路10号"))).toBe(true);
    expect(fields.moduleStatus?.shareholders.state).toBe("loaded");
  });
});

describe("Riskbird business-information tab supplement", () => {
  it("clicks the business-info tab, collects bidding/licenses/customers/annual links, and restores the original tab", async () => {
    const dom = new JSDOM(
      `
      <div class="info-tabs-top">
        <div class="info-tabs-item info-tabs-item-checked">基本信息 2</div>
        <div class="info-tabs-item">经营信息 64</div>
      </div>
      <div id="page"></div>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    dom.window.scrollTo = (() => undefined) as typeof dom.window.scrollTo;
    const tabs = Array.from(document.querySelectorAll<HTMLElement>(".info-tabs-item"));
    const page = document.getElementById("page")!;
    const basicHtml = "<p>基本信息</p>";
    const businessHtml = `
      <table><thead><tr><th>序号</th><th>公告标题</th><th>企业角色</th><th>招标方</th><th>公告类型</th><th>项目预算</th><th>地区</th><th>公告日期</th><th>内容</th></tr></thead>
        <tbody><tr><td>1</td><td>某采购项目公告</td><td>候选人</td><td>某采购人</td><td>中标公告</td><td>100万元</td><td>河南</td><td>2024-04-01</td><td>详情</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>许可文件编号/证书编号</th><th>许可文件名称</th><th>许可内容</th><th>许可机关</th><th>有效期自</th><th>有效期至</th><th>内容</th></tr></thead>
        <tbody><tr><td>1</td><td>LIC-001</td><td>某许可证</td><td>许可内容</td><td>某机关</td><td>2020-01-01</td><td>2030-01-01</td><td>详情</td></tr></tbody></table>
      <table><thead><tr><th>序号</th><th>客户名称</th><th>经营状态</th><th>合作次数</th><th>合作金额（万元）</th><th>合作日期</th><th>数据来源</th><th>所有合作</th></tr></thead>
        <tbody><tr><td>1</td><td>某客户</td><td>在营</td><td>3</td><td>50</td><td>2024-01-01</td><td>公告</td><td>详情</td></tr></tbody></table>
      <a href="/detail/annualReport/eX?arCheYear=2024">2024年度报告 2025-03-01</a>
    `;
    page.innerHTML = basicHtml;
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => {
        tabs.forEach((item) => item.classList.toggle("info-tabs-item-checked", item === tab));
        page.innerHTML = index === 1 ? businessHtml : basicHtml;
      });
    });

    const result = await collectRiskbirdBusinessInfo(document, 0);

    expect(result.warnings).toEqual([]);
    expect(result.fields.biddingRecords?.[0]).toMatchObject({ title: "某采购项目公告", role: "候选人" });
    expect(result.fields.administrativeLicenses?.[0]).toMatchObject({ certificateNo: "LIC-001" });
    expect(result.fields.customers?.[0]).toMatchObject({ customerName: "某客户", cooperationCount: 3 });
    expect(result.fields.annualReportLinks?.[0]).toMatchObject({ year: 2024 });
    expect(tabs[0].classList.contains("info-tabs-item-checked")).toBe(true);
    expect(page.textContent).toContain("基本信息");
  });

  it("keeps the business tab active and restores scroll when capture starts on that tab", async () => {
    const dom = new JSDOM(
      `
      <div class="info-tabs-top">
        <div class="info-tabs-item">基本信息 2</div>
        <div class="info-tabs-item info-tabs-item-checked">经营信息 1</div>
      </div>
      <div id="page">
        <table><thead><tr><th>序号</th><th>公告标题</th><th>企业角色</th><th>招标方</th><th>公告类型</th><th>项目预算</th><th>地区</th><th>公告日期</th><th>内容</th></tr></thead>
          <tbody><tr><td>1</td><td>某项目公告</td><td>候选人</td><td>某采购人</td><td>中标公告</td><td>10万元</td><td>河南</td><td>2024-04-01</td><td>详情</td></tr></tbody></table>
      </div>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    const scrollTo = vi.fn();
    dom.window.scrollTo = scrollTo as unknown as typeof dom.window.scrollTo;

    const result = await collectRiskbirdBusinessInfo(document, 0);

    expect(result.fields.biddingRecords).toHaveLength(1);
    const tabs = Array.from(document.querySelectorAll<HTMLElement>(".info-tabs-item"));
    expect(tabs[1].classList.contains("info-tabs-item-checked")).toBe(true);
    expect(scrollTo).toHaveBeenCalledWith(dom.window.scrollX, dom.window.scrollY);
  });

  it("does not warn when business-info page legitimately has zero business tables but annual reports are rendered", async () => {
    const dom = new JSDOM(
      `
      <div class="info-tabs-top">
        <div class="info-tabs-item info-tabs-item-checked">基本信息 1</div>
        <div class="info-tabs-item">经营信息 7</div>
      </div>
      <div id="page"><p>基本信息</p></div>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    dom.window.scrollTo = (() => undefined) as typeof dom.window.scrollTo;
    const tabs = Array.from(document.querySelectorAll<HTMLElement>(".info-tabs-item"));
    const page = document.getElementById("page")!;
    const basicHtml = "<p>基本信息</p>";
    const businessHtml = `
      <div class="xs-data-module-header-title">企业年报</div>
      <a href="/detail/annualReport/eX?arCheYear=2024">2024年度报告 2025-03-01</a>
    `;
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => {
        tabs.forEach((item) => item.classList.toggle("info-tabs-item-checked", item === tab));
        page.innerHTML = index === 1 ? businessHtml : basicHtml;
      });
    });

    const result = await collectRiskbirdBusinessInfo(document, 1);

    expect(result.warnings).toEqual([]);
    expect(result.fields.annualReportLinks).toHaveLength(1);
    expect(result.fields.biddingRecords).toEqual([]);
    expect(tabs[0].classList.contains("info-tabs-item-checked")).toBe(true);
  });

  it("switches from a non-basic top tab back to 基本信息 so basic fields are available before capture", async () => {
    const dom = new JSDOM(
      `
      <div class="info-tabs-top">
        <div class="info-tabs-item">基本信息 2</div>
        <div class="info-tabs-item info-tabs-item-checked">经营信息 3</div>
      </div>
      <div id="page"><p>business</p></div>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    const tabs = Array.from(document.querySelectorAll<HTMLElement>(".info-tabs-item"));
    const page = document.getElementById("page")!;
    const basicHtml =
      '<table class="xs-descriptions-box"><tbody><tr><th>统一社会信用代码</th><td>TESTCODE</td></tr></tbody></table>';
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => {
        tabs.forEach((item) => item.classList.toggle("info-tabs-item-checked", item === tab));
        page.innerHTML = index === 0 ? basicHtml : "<p>business</p>";
      });
    });

    const ok = await activateRiskbirdBasicTab(document, 0);

    expect(ok).toBe(true);
    expect(tabs[0].classList.contains("info-tabs-item-checked")).toBe(true);
    expect(page.textContent).toContain("统一社会信用代码");
  });
});
