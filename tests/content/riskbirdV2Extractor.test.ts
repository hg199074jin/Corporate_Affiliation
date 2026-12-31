import { JSDOM } from "jsdom";
import { vi } from "vitest";
import {
  activateRiskbirdBasicTab,
  collectRiskbirdBasicPagedModules,
  collectRiskbirdBusinessInfo,
  extractRiskbirdV2Fields,
  readRiskbirdMenuCounts,
} from "../../src/content/riskbirdV2Extractor";

function createPagedBranchesDocument(total: number): Document {
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const rows = Array.from({ length: total }, (_, index) => ({
    name: `分支机构${index + 1}有限公司`,
    manager: `负责人${index + 1}`,
    date: `2020-01-${String(index + 1).padStart(2, "0")}`,
    status: "在营",
  }));
  const dom = new JSDOM(
    `
    <div class="info-tabs-menu-column-item">分支机构 ${total}</div>
    <div class="info-tabs-menu-column-item disabled">股东信息 0</div>
    <div class="info-tabs-menu-column-item disabled">实际控制人 0</div>
    <div class="info-tabs-menu-column-item disabled">受益所有人 0</div>
    <div class="info-tabs-menu-column-item disabled">受益股东 0</div>
    <div class="info-tabs-menu-column-item disabled">高级职员 0</div>
    <div class="info-tabs-menu-column-item disabled">对外投资 0</div>
    <div class="info-tabs-menu-column-item disabled">所属集团 0</div>
    <div class="xs-data-module-box">
      <div class="xs-data-module-header-title">分支机构</div>
      <table>
        <thead><tr><th>序号</th><th>分支机构名称</th><th>负责人</th><th>成立日期</th><th>状态</th></tr></thead>
        <tbody></tbody>
      </table>
      <div class="xs-pagination-wrap ent-pagination" current-page="1">
        <div class="el-pagination is-background ent-pagination">
          <button type="button" class="btn-prev" disabled aria-disabled="true">上一页</button>
          <ul class="el-pager">
            ${Array.from({ length: pageCount }, (_, index) => `<li class="number">${index + 1}</li>`).join("")}
          </ul>
          <button type="button" class="btn-next" aria-disabled="false">下一页</button>
        </div>
      </div>
    </div>
    `,
    { url: "https://www.riskbird.com/ent/test.html?entid=test" },
  );
  const document = dom.window.document;
  dom.window.scrollTo = (() => undefined) as typeof dom.window.scrollTo;
  const tbody = document.querySelector("tbody")!;
  const pager = document.querySelector<HTMLElement>(".xs-pagination-wrap.ent-pagination")!;
  let currentPage = 1;
  const render = (): void => {
    const start = (currentPage - 1) * pageSize;
    tbody.innerHTML = rows
      .slice(start, start + pageSize)
      .map(
        (row, index) =>
          `<tr><td>${start + index + 1}</td><td>${row.name}</td><td>${row.manager}</td><td>${row.date}</td><td>${row.status}</td></tr>`,
      )
      .join("");
    pager.setAttribute("current-page", String(currentPage));
    pager.querySelectorAll<HTMLElement>(".el-pager li.number").forEach((item, index) => {
      item.classList.toggle("is-active", index + 1 === currentPage);
    });
    const previous = pager.querySelector<HTMLButtonElement>(".btn-prev")!;
    previous.disabled = currentPage === 1;
    previous.setAttribute("aria-disabled", String(currentPage === 1));
    const next = pager.querySelector<HTMLButtonElement>(".btn-next")!;
    next.disabled = currentPage === pageCount;
    next.setAttribute("aria-disabled", String(currentPage === pageCount));
  };
  pager.querySelector<HTMLButtonElement>(".btn-prev")!.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      render();
    }
  });
  pager.querySelector<HTMLButtonElement>(".btn-next")!.addEventListener("click", () => {
    if (currentPage < pageCount) {
      currentPage += 1;
      render();
    }
  });
  render();
  return document;
}

function createRacePagerDocument(updateAfterMs: number | null): Document {
  const pageRows = (page: number): string =>
    Array.from({ length: 5 }, (_, index) => {
      const number = (page - 1) * 5 + index + 1;
      return `<tr><td>${number}</td><td>分支机构${number}有限公司</td><td>负责人${number}</td><td>2020-01-0${page}</td><td>在营</td></tr>`;
    }).join("");
  const dom = new JSDOM(
    `
    <div class="info-tabs-menu-column-item">分支机构 10</div>
    <div class="info-tabs-menu-column-item disabled">股东信息 0</div>
    <div class="info-tabs-menu-column-item disabled">实际控制人 0</div>
    <div class="info-tabs-menu-column-item disabled">受益所有人 0</div>
    <div class="info-tabs-menu-column-item disabled">受益股东 0</div>
    <div class="info-tabs-menu-column-item disabled">高级职员 0</div>
    <div class="info-tabs-menu-column-item disabled">对外投资 0</div>
    <div class="info-tabs-menu-column-item disabled">所属集团 0</div>
    <div class="xs-data-module-box">
      <div class="xs-data-module-header-title">分支机构</div>
      <table>
        <thead><tr><th>序号</th><th>分支机构名称</th><th>负责人</th><th>成立日期</th><th>状态</th></tr></thead>
        <tbody>${pageRows(1)}</tbody>
      </table>
      <div class="xs-pagination-wrap ent-pagination" current-page="1">
        <div class="el-pagination is-background ent-pagination">
          <button type="button" class="btn-prev" disabled aria-disabled="true">上一页</button>
          <ul class="el-pager"><li class="number is-active">1</li><li class="number">2</li></ul>
          <button type="button" class="btn-next" aria-disabled="false">下一页</button>
        </div>
      </div>
    </div>
    `,
    { url: "https://www.riskbird.com/ent/race.html?entid=race" },
  );
  const document = dom.window.document;
  dom.window.scrollTo = (() => undefined) as typeof dom.window.scrollTo;
  const tbody = document.querySelector("tbody")!;
  const pager = document.querySelector<HTMLElement>(".xs-pagination-wrap.ent-pagination")!;
  let current = 1;
  pager.querySelector<HTMLButtonElement>(".btn-next")!.addEventListener("click", () => {
    if (current !== 1) return;
    current = 2;
    pager.setAttribute("current-page", "2");
    pager.querySelectorAll<HTMLElement>(".el-pager li.number").forEach((item, index) => {
      item.classList.toggle("is-active", index === 1);
    });
    if (updateAfterMs !== null) {
      setTimeout(() => {
        if (current === 2) tbody.innerHTML = pageRows(2);
      }, updateAfterMs);
    }
  });
  pager.querySelector<HTMLButtonElement>(".btn-prev")!.addEventListener("click", () => {
    if (current !== 2) return;
    current = 1;
    pager.setAttribute("current-page", "1");
    pager.querySelectorAll<HTMLElement>(".el-pager li.number").forEach((item, index) => {
      item.classList.toggle("is-active", index === 0);
    });
    tbody.innerHTML = pageRows(1);
  });
  return document;
}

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

  it("extracts real bidding detail links, announcement ids and raw row text", () => {
    const dom = new JSDOM(
      `
      <table>
        <thead><tr><th>序号</th><th>公告标题</th><th>企业角色</th><th>招标方</th><th>公告类型</th><th>地区</th><th>公告日期</th><th>内容</th></tr></thead>
        <tbody>
          <tr>
            <td>1</td>
            <td>某采购项目公告</td>
            <td>投标方</td>
            <td><a href="/ent/tenderer.html?entid=sameTenderer">某采购人</a></td>
            <td>中标公告</td><td>河南</td><td>2024-04-20</td>
            <td><a href="/detail/bidding?id=ABC123&orderNo=WEB123">详情</a></td>
          </tr>
          <tr>
            <td>2</td>
            <td>无公告详情链接的项目</td>
            <td>投标方</td>
            <td><a href="/ent/tenderer.html?entid=sameTenderer">某采购人</a></td>
            <td>招标公告</td><td>河南</td><td>2024-04-21</td>
            <td>详情</td>
          </tr>
        </tbody>
      </table>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    const fields = extractRiskbirdV2Fields(document, document.body.textContent ?? "", null, []);
    const bid = fields.biddingRecords?.[0];

    expect(bid).toMatchObject({
      title: "某采购项目公告",
      role: "投标方",
      announcementId: "bidding:ABC123",
      detailUrl: "https://www.riskbird.com/detail/bidding?id=ABC123&orderNo=WEB123",
    });
    expect(bid?.rawText).toContain("投标方");
    expect(bid?.rawText).toContain("2024-04-20");
    const noDetailLink = fields.biddingRecords?.[1];
    expect(noDetailLink?.announcementId).toBeNull();
    expect(noDetailLink?.detailUrl).toBeNull();
  });

  it("keeps raw change text while excluding business-scope text from historical address records", () => {
    const dom = new JSDOM(`<div></div>`, {
      url: "https://www.riskbird.com/ent/test.html?entid=test",
    });
    const scopeText = "供应链管理；企业管理咨询；市场营销策划；道路普通货物运输";
    const retainedChanges = [
      {
        date: "2024-06-01",
        item: "公司住所变更",
        before: scopeText,
        after: "河南省郑州市金水区花园路88号",
      },
      {
        date: "2020-06-01",
        item: "公司住所变更",
        before: "河南省洛阳市西工区旧路2号",
        after: "河南省郑州市金水区某路1号",
      },
    ];
    const fields = extractRiskbirdV2Fields(
      dom.window.document,
      "",
      "河南省郑州市金水区某路1号",
      retainedChanges,
    );

    expect(fields.addressRecords?.some((item) => item.address.includes("供应链管理"))).toBe(false);
    expect(
      fields.addressRecords?.some(
        (item) =>
          item.kind === "historical" &&
          item.address.includes("花园路88号") &&
          item.verificationStatus === "verified",
      ),
    ).toBe(true);
    expect(
      fields.addressRecords?.some(
        (item) =>
          item.kind === "historical" &&
          item.address.includes("旧路2号") &&
          item.verificationStatus === "verified",
      ),
    ).toBe(true);
    expect(retainedChanges[0].before).toBe(scopeText);
  });

  it("extracts recruitment postings and qualification certificates without confusing them with administrative licenses", () => {
    const dom = new JSDOM(
      `
      <table>
        <thead><tr><th>序号</th><th>招聘职位</th><th>发布日期</th><th>薪资</th><th>职位经验</th><th>办公地点</th><th>内容</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>高级食品研发工程师</td><td>2024-05-01</td><td>面议</td><td>3年</td><td>河南省漯河市经济技术开发区</td><td>联系电话 13800001234</td></tr>
        </tbody>
      </table>
      <table>
        <thead><tr><th>序号</th><th>证书编号</th><th>证书名称/认证项目</th><th>发证机构</th><th>证书状态</th><th>发证日期</th><th>有效期至</th><th>内容</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>CERT-001</td><td>食品生产资质</td><td>某认证机构</td><td>有效</td><td>2024-01-01</td><td>2027-01-01</td><td>认证范围</td></tr>
        </tbody>
      </table>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    const fields = extractRiskbirdV2Fields(document, document.body.textContent ?? "", null, []);

    expect(fields.recruitmentRecords?.[0]).toMatchObject({
      position: "高级食品研发工程师",
      publishDate: "2024-05-01",
      location: "河南省漯河市经济技术开发区",
    });
    expect(fields.recruitmentRecords?.[0].rawText).toContain("13800001234");
    expect(fields.qualificationCertificates?.[0]).toMatchObject({
      certificateNo: "CERT-001",
      name: "食品生产资质",
      authority: "某认证机构",
      status: "有效",
    });
    expect(fields.administrativeLicenses).toEqual([]);
  });
});

describe("Riskbird business-information tab supplement", () => {
  it("clicks the business-info tab, collects bidding/licenses/customers/annual links, and restores the original tab", async () => {
    const dom = new JSDOM(
      `
      <div class="info-tabs-menu-column-item">招投标 1</div>
      <div class="info-tabs-menu-column-item">行政许可 1</div>
      <div class="info-tabs-menu-column-item">客户 1</div>
      <div class="info-tabs-menu-column-item disabled">招聘信息 0</div>
      <div class="info-tabs-menu-column-item disabled">资质证书 0</div>
      <div class="info-tabs-menu-column-item">企业年报 1</div>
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
      <div class="info-tabs-menu-column-item">招投标 1</div>
      <div class="info-tabs-menu-column-item disabled">行政许可 0</div>
      <div class="info-tabs-menu-column-item disabled">客户 0</div>
      <div class="info-tabs-menu-column-item disabled">招聘信息 0</div>
      <div class="info-tabs-menu-column-item disabled">资质证书 0</div>
      <div class="info-tabs-menu-column-item disabled">企业年报 0</div>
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
      <div class="info-tabs-menu-column-item disabled">招投标 0</div>
      <div class="info-tabs-menu-column-item disabled">行政许可 0</div>
      <div class="info-tabs-menu-column-item disabled">客户 0</div>
      <div class="info-tabs-menu-column-item disabled">招聘信息 0</div>
      <div class="info-tabs-menu-column-item disabled">资质证书 0</div>
      <div class="info-tabs-menu-column-item">企业年报 1</div>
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

describe("Riskbird pagination and capture coverage", () => {
  it("collects every visible page, records total/visited pages/time range, and restores the original page", async () => {
    const document = createPagedBranchesDocument(23);

    const result = await collectRiskbirdBasicPagedModules(document, 0);
    const status = result.fields.moduleStatus?.branches;

    expect(result.fields.branches).toHaveLength(23);
    expect(status).toMatchObject({
      state: "loaded",
      expected: 23,
      collected: 23,
      pages: 3,
      visitedPages: 3,
    });
    expect(status?.timeRange).toEqual({ start: "2020-01-01", end: "2020-01-23" });
    expect(document.querySelector(".xs-pagination-wrap.ent-pagination")?.getAttribute("current-page")).toBe("1");
    expect(result.warnings).toEqual([]);
  });

  it("marks capped pagination as partial with an explicit gap instead of claiming complete", async () => {
    const document = createPagedBranchesDocument(23);

    const result = await collectRiskbirdBasicPagedModules(document, 0, { maxPages: 1 });
    const status = result.fields.moduleStatus?.branches;

    expect(result.fields.branches).toHaveLength(10);
    expect(status).toMatchObject({
      state: "partial",
      expected: 23,
      collected: 10,
      pages: 3,
      visitedPages: 1,
      retryable: true,
    });
    expect(status?.note).toContain("分页上限1页");
    expect(result.warnings.join(" ")).toContain("分支机构采集不完整");
    expect(result.warnings.join(" ")).toContain("不能据此排除关联");
  });

  it("distinguishes skeleton timeout from a page-confirmed zero count", async () => {
    const dom = new JSDOM(
      `
      <div class="info-tabs-menu-column-item">股东信息 5</div>
      <div class="info-tabs-menu-column-item disabled">分支机构 0</div>
      <div class="xs-data-module-box">
        <div class="xs-data-module-header-title">股东信息</div>
        <table>
          <thead><tr><th>股东名称</th><th>认缴出资比例</th></tr></thead>
          <tbody><tr><td><span class="xs-skeleton"></span></td><td><span class="xs-skeleton"></span></td></tr></tbody>
        </table>
      </div>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );

    const result = await collectRiskbirdBasicPagedModules(dom.window.document, 0);

    expect(result.fields.moduleStatus?.shareholders).toMatchObject({
      state: "timeout",
      expected: 5,
      collected: 0,
      retryable: true,
    });
    expect(result.fields.moduleStatus?.branches).toMatchObject({
      state: "empty",
      expected: 0,
      collected: 0,
    });
    expect(result.warnings.join(" ")).toContain("股东信息采集不完整");
    expect(result.warnings.join(" ")).not.toContain("分支机构采集不完整");
  });

  it("reads module menu counts including 999+ unknown totals", () => {
    const dom = new JSDOM(`
      <div class="info-tabs-menu-column-item">分支机构 93</div>
      <div class="info-tabs-menu-column-item">行政许可 999+</div>
      <div class="info-tabs-menu-column-item disabled">客户 0</div>
      <div class="info-tabs-menu-column-item disabled">实际控制人</div>
    `);

    const counts = readRiskbirdMenuCounts(dom.window.document);

    expect(counts.get("分支机构")).toEqual({ expected: 93, rawCount: "93", disabled: false });
    expect(counts.get("行政许可")).toEqual({ expected: null, rawCount: "999+", disabled: false });
    expect(counts.get("客户")).toEqual({ expected: 0, rawCount: "0", disabled: true });
    expect(counts.get("实际控制人")).toEqual({ expected: null, rawCount: null, disabled: true });
  });

  it("merges listed-company executives from 上市信息 and marks the executive list complete", async () => {
    const dom = new JSDOM(
      `
      <div class="info-tabs-menu-column-item">高级职员 2</div>
      <div class="info-tabs-menu-column-item">企业高管 3</div>
      <div class="info-tabs-top">
        <div class="info-tabs-item info-tabs-item-checked">基本信息 1</div>
        <div class="info-tabs-item">上市信息 3</div>
      </div>
      <div id="page"></div>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    const tabs = Array.from(document.querySelectorAll<HTMLElement>(".info-tabs-top .info-tabs-item"));
    const page = document.getElementById("page")!;
    const basicHtml = `
      <div class="xs-data-module-box">
        <div class="xs-data-module-header-title">高级职员</div>
        <table><thead><tr><th>序号</th><th>人员姓名</th><th>职位</th></tr></thead>
        <tbody><tr><td>1</td><td>张三</td><td>董事</td></tr><tr><td>2</td><td>李四</td><td>监事</td></tr></tbody></table>
      </div>
    `;
    const listedHtml = `
      <div class="xs-data-module-box">
        <div class="xs-data-module-header-title">企业高管</div>
        <table><thead><tr><th>序号</th><th>高管姓名</th><th>职位</th></tr></thead>
        <tbody><tr><td>1</td><td>张三</td><td>董事</td></tr><tr><td>2</td><td>李四</td><td>监事</td></tr><tr><td>3</td><td>王五</td><td>总经理</td></tr></tbody></table>
      </div>
    `;
    page.innerHTML = basicHtml;
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => {
        tabs.forEach((item) => item.classList.toggle("info-tabs-item-checked", item === tab));
        page.innerHTML = index === 1 ? listedHtml : basicHtml;
      });
    });

    const result = await collectRiskbirdBasicPagedModules(document, 0);

    expect(result.fields.executives).toHaveLength(3);
    expect(result.fields.moduleStatus?.executives).toMatchObject({
      state: "loaded",
      expected: 3,
      collected: 3,
    });
    expect(result.fields.moduleStatus?.executives?.note).toContain("上市信息企业高管");
    expect(tabs[0].classList.contains("info-tabs-item-checked")).toBe(true);
  });

  it("does not let loaded listed-company executives replace an incomplete basic executive source", async () => {
    const dom = new JSDOM(
      `
      <div class="info-tabs-menu-column-item">高级职员 2</div>
      <div class="info-tabs-menu-column-item">企业高管 3</div>
      <div class="info-tabs-top">
        <div class="info-tabs-item info-tabs-item-checked">基本信息 1</div>
        <div class="info-tabs-item">上市信息 3</div>
      </div>
      <div id="page"></div>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    const tabs = Array.from(document.querySelectorAll<HTMLElement>(".info-tabs-top .info-tabs-item"));
    const page = document.getElementById("page")!;
    const basicHtml = `
      <div class="xs-data-module-box">
        <div class="xs-data-module-header-title">高级职员</div>
        <table><thead><tr><th>序号</th><th>人员姓名</th><th>职位</th></tr></thead>
        <tbody><tr><td><span class="xs-skeleton"></span></td><td><span class="xs-skeleton"></span></td><td><span class="xs-skeleton"></span></td></tr></tbody></table>
      </div>
    `;
    const listedHtml = `
      <div class="xs-data-module-box">
        <div class="xs-data-module-header-title">企业高管</div>
        <table><thead><tr><th>序号</th><th>高管姓名</th><th>职位</th></tr></thead>
        <tbody><tr><td>1</td><td>张三</td><td>董事</td></tr><tr><td>2</td><td>李四</td><td>监事</td></tr><tr><td>3</td><td>王五</td><td>总经理</td></tr></tbody></table>
      </div>
    `;
    page.innerHTML = basicHtml;
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => {
        tabs.forEach((item) => item.classList.toggle("info-tabs-item-checked", item === tab));
        page.innerHTML = index === 1 ? listedHtml : basicHtml;
      });
    });

    const result = await collectRiskbirdBasicPagedModules(document, 0);

    expect(result.fields.executives).toHaveLength(3);
    expect(result.fields.moduleStatus?.executives).toMatchObject({
      state: "partial",
      expected: 3,
      collected: 3,
      retryable: true,
    });
    expect(result.fields.moduleStatus?.executives?.note).toContain("两来源未全部完整");
    expect(result.fields.moduleStatus?.executives?.note).toContain("P04不按完整名单计算");
  });

  it("paginates business bidding records and treats confirmed zero modules as empty", async () => {
    const pageCount = 2;
    const rows = Array.from({ length: 12 }, (_, index) => ({
      title: `测试项目公告${index + 1}`,
      date: `2024-02-${String(index + 1).padStart(2, "0")}`,
    }));
    const dom = new JSDOM(
      `
      <div class="info-tabs-menu-column-item">招投标 12</div>
      <div class="info-tabs-menu-column-item disabled">行政许可 0</div>
      <div class="info-tabs-menu-column-item disabled">客户 0</div>
      <div class="info-tabs-menu-column-item disabled">招聘信息 0</div>
      <div class="info-tabs-menu-column-item disabled">资质证书 0</div>
      <div class="info-tabs-menu-column-item">企业年报 1</div>
      <div class="info-tabs-top">
        <div class="info-tabs-item info-tabs-item-checked">基本信息 1</div>
        <div class="info-tabs-item">经营信息 12</div>
      </div>
      <div id="page"></div>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    dom.window.scrollTo = (() => undefined) as typeof dom.window.scrollTo;
    const tabs = Array.from(document.querySelectorAll<HTMLElement>(".info-tabs-item"));
    const page = document.getElementById("page")!;
    const basicHtml = "<p>basic</p>";
    const businessHtml = `
      <div class="xs-data-module-box">
        <div class="xs-data-module-header-title">招投标</div>
        <table>
          <thead><tr><th>序号</th><th>公告标题</th><th>企业角色</th><th>招标方</th><th>公告日期</th></tr></thead>
          <tbody></tbody>
        </table>
        <div class="xs-pagination-wrap ent-pagination" current-page="1">
          <div class="el-pagination is-background ent-pagination">
            <button type="button" class="btn-prev" disabled aria-disabled="true">上一页</button>
            <ul class="el-pager"><li class="number is-active">1</li><li class="number">2</li></ul>
            <button type="button" class="btn-next" aria-disabled="false">下一页</button>
          </div>
        </div>
      </div>
      <a href="/detail/annualReport/eX?arCheYear=2024">2024年度报告 2025-03-01</a>
    `;
    page.innerHTML = basicHtml;
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => {
        tabs.forEach((item) => item.classList.toggle("info-tabs-item-checked", item === tab));
        page.innerHTML = index === 1 ? businessHtml : basicHtml;
        if (index === 1) {
          const tbody = page.querySelector("tbody")!;
          const pager = page.querySelector<HTMLElement>(".xs-pagination-wrap.ent-pagination")!;
          let currentPage = 1;
          const render = (): void => {
            const start = (currentPage - 1) * 10;
            tbody.innerHTML = rows
              .slice(start, start + 10)
              .map((row, rowIndex) => `<tr><td>${start + rowIndex + 1}</td><td>${row.title}</td><td>招标方</td><td>采购人</td><td>${row.date}</td></tr>`)
              .join("");
            pager.setAttribute("current-page", String(currentPage));
            pager.querySelectorAll<HTMLElement>(".el-pager li.number").forEach((item, itemIndex) => {
              item.classList.toggle("is-active", itemIndex + 1 === currentPage);
            });
          };
          pager.querySelector<HTMLButtonElement>(".btn-next")!.addEventListener("click", () => {
            if (currentPage < pageCount) {
              currentPage += 1;
              render();
            }
          });
          pager.querySelector<HTMLButtonElement>(".btn-prev")!.addEventListener("click", () => {
            if (currentPage > 1) {
              currentPage -= 1;
              render();
            }
          });
          render();
        }
      });
    });

    const result = await collectRiskbirdBusinessInfo(document, 0);

    expect(result.fields.biddingRecords).toHaveLength(12);
    expect(result.fields.moduleStatus?.biddingRecords).toMatchObject({
      state: "loaded",
      expected: 12,
      collected: 12,
      pages: 2,
      visitedPages: 2,
    });
    expect(result.fields.moduleStatus?.biddingRecords?.timeRange).toEqual({
      start: "2024-02-01",
      end: "2024-02-12",
    });
    expect(result.fields.moduleStatus?.administrativeLicenses).toMatchObject({
      state: "empty",
      expected: 0,
      collected: 0,
    });
    expect(result.fields.moduleStatus?.customers).toMatchObject({ state: "empty", expected: 0 });
    expect(result.fields.moduleStatus?.annualReportLinks).toMatchObject({
      state: "loaded",
      expected: 1,
      collected: 1,
    });
    expect(result.warnings).toEqual([]);
    expect(tabs[0].classList.contains("info-tabs-item-checked")).toBe(true);
  });

  it("waits through a page-number-first/data-lags transition and records per-page stats/fingerprints", async () => {
    const document = createRacePagerDocument(260);

    const result = await collectRiskbirdBasicPagedModules(document, 20);
    const status = result.fields.moduleStatus?.branches;

    expect(result.fields.branches).toHaveLength(10);
    expect(status).toMatchObject({
      state: "loaded",
      expected: 10,
      collected: 10,
      pages: 2,
      visitedPages: 2,
      retries: 0,
    });
    expect(status?.pageStats).toHaveLength(2);
    expect(status?.pageStats?.[0]).toMatchObject({ page: 1, rawRows: 5, validRows: 5, uniqueRecords: 5 });
    expect(status?.pageStats?.[1]).toMatchObject({
      page: 2,
      rawRows: 5,
      validRows: 5,
      uniqueRecords: 5,
      collectedUnique: 10,
    });
    expect(status?.pageStats?.[0].fingerprint).not.toBe(status?.pageStats?.[1].fingerprint);
    expect(status?.note).toContain("逐页统计");
  });

  it("does not accept stale duplicate rows as a new page; marks partial and records limited retries", async () => {
    const document = createRacePagerDocument(null);

    const result = await collectRiskbirdBasicPagedModules(document, 0);
    const status = result.fields.moduleStatus?.branches;

    expect(result.fields.branches).toHaveLength(5);
    expect(status).toMatchObject({
      state: "partial",
      expected: 10,
      collected: 5,
      pages: 2,
      visitedPages: 1,
      retries: 1,
      retryable: true,
    });
    expect(status?.pageStats).toHaveLength(1);
    expect(status?.note).toContain("数据未刷新");
    expect(status?.note).toContain("有限重试1次");
  });

  it("clicks the page-provided reload button once when a module remains skeleton and then reads real rows", async () => {
    const dom = new JSDOM(
      `
      <div class="info-tabs-menu-column-item">分支机构 2</div>
      <div class="xs-data-module-box">
        <div class="xs-data-module-header-title">分支机构</div>
        <table>
          <thead><tr><th>序号</th><th>分支机构名称</th><th>负责人</th><th>成立日期</th><th>状态</th></tr></thead>
          <tbody>
            <tr><td>1</td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td></tr>
            <tr><td>2</td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td></tr>
          </tbody>
        </table>
        <button type="button">重新加载</button>
      </div>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    dom.window.scrollTo = (() => undefined) as typeof dom.window.scrollTo;
    const button = document.querySelector("button")!;
    let clicks = 0;
    button.addEventListener("click", () => {
      clicks += 1;
      document.querySelector("tbody")!.innerHTML = `
        <tr><td>1</td><td>分支机构甲有限公司</td><td>负责人甲</td><td>2020-01-01</td><td>在营</td></tr>
        <tr><td>2</td><td>分支机构乙有限公司</td><td>负责人乙</td><td>2021-01-01</td><td>在营</td></tr>
      `;
    });

    const result = await collectRiskbirdBasicPagedModules(document, 20, {
      reloadOnSkeleton: true,
      readyTimeoutMs: 600,
      naturalWaitMs: 100,
    });

    expect(clicks).toBe(1);
    expect(result.fields.branches).toHaveLength(2);
    expect(result.fields.moduleStatus?.branches).toMatchObject({
      state: "loaded",
      expected: 2,
      collected: 2,
      pages: 1,
      visitedPages: 1,
    });
  });

  it("prefetches all skeleton module reloads together instead of waiting on modules sequentially", async () => {
    const dom = new JSDOM(
      `
      <div class="info-tabs-menu-column-item">股东信息 1</div>
      <div class="info-tabs-menu-column-item">分支机构 1</div>
      <div class="xs-data-module-box">
        <div class="xs-data-module-header-title">股东信息</div>
        <table><thead><tr><th>序号</th><th>股东名称</th><th>持股比例</th><th>股东性质</th></tr></thead>
        <tbody><tr><td>1</td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td></tr></tbody></table>
        <button type="button">重新加载</button>
      </div>
      <div class="xs-data-module-box">
        <div class="xs-data-module-header-title">分支机构</div>
        <table><thead><tr><th>序号</th><th>分支机构名称</th><th>负责人</th><th>成立日期</th><th>状态</th></tr></thead>
        <tbody><tr><td>1</td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td><td><div class="xs-skeleton"></div></td></tr></tbody></table>
        <button type="button">重新加载</button>
      </div>
      `,
      { url: "https://www.riskbird.com/ent/test.html?entid=test" },
    );
    const document = dom.window.document;
    dom.window.scrollTo = (() => undefined) as typeof dom.window.scrollTo;
    const clickOrder: string[] = [];
    const buttons = Array.from(document.querySelectorAll("button"));
    buttons[0].addEventListener("click", () => {
      clickOrder.push("shareholders");
      document.querySelectorAll("tbody")[0].innerHTML =
        '<tr><td>1</td><td>股东甲</td><td>60%</td><td>个人</td></tr>';
    });
    buttons[1].addEventListener("click", () => {
      clickOrder.push("branches");
      document.querySelectorAll("tbody")[1].innerHTML =
        '<tr><td>1</td><td>分支甲</td><td>负责人甲</td><td>2020-01-01</td><td>在营</td></tr>';
    });

    const result = await collectRiskbirdBasicPagedModules(document, 20, {
      prefetchReload: true,
      prefetchWaitMs: 500,
      shortReadyTimeoutMs: 300,
    });

    expect(clickOrder.sort()).toEqual(["branches", "shareholders"]);
    expect(result.fields.shareholderDetails).toHaveLength(1);
    expect(result.fields.branches).toHaveLength(1);
    expect(result.fields.moduleStatus?.shareholders?.state).toBe("loaded");
    expect(result.fields.moduleStatus?.branches?.state).toBe("loaded");
  });
});
