import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { extractCicpaFieldsFromFrame } from "../../src/content/cicpaExtractor";

function matrixBox(title: string, headers: string[], rows: string[][]): string {
  return `
    <div class="box">
      <div class="box-title">${title}</div>
      <table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead></table>
      <table><tbody>${rows
        .map((row) => `<tr>${row.map((value) => `<td>${value}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>
    </div>
  `;
}

function createCicpaFrameDocument(): Document {
  const html = `
    <html><head><title>样例科技股份有限公司-同花顺企业数据库</title></head>
    <body>
      <div class="header">样例科技股份有限公司 电话：13800000001 邮箱：contact@example.cn 官网：https://www.example.cn 地址：河南省郑州市金水区样例路8号</div>
      <div class="box">
        <div>工商信息</div>
        <table><tbody>
          <tr><td>企业名称</td><td>样例科技股份有限公司</td><td>统一社会信用代码</td><td>91410000SYNTHETIC01</td></tr>
          <tr><td>法定代表人</td><td>张三</td><td>经营状态</td><td>存续</td></tr>
          <tr><td>成立日期</td><td>2018-05-01</td><td>注册资本</td><td>1000万元人民币</td></tr>
          <tr><td>电话</td><td>13800000001;0371-88880000</td><td>邮件地址</td><td>contact@example.cn;legal@example.cn</td></tr>
          <tr><td>网址</td><td>https://www.example.cn</td><td>公司类型</td><td>股份有限公司</td></tr>
          <tr><td>企业地址</td><td>河南省郑州市金水区样例路8号</td><td>经营范围</td><td>软件开发；技术服务</td></tr>
        </tbody></table>
      </div>
      ${matrixBox("股东信息2", ["序号", "股东名称", "持股数量(股)", "持股比例", "股本性质", "股东性质"], [
        ["1", "张三", "6000000", "60.00%", "流通A股", "个人"],
        ["2", "乙投资有限公司", "4000000", "40.00%", "流通A股", "企业"],
      ])}
      ${matrixBox("主要人员1", ["序号", "姓名", "职务", "任职日期"], [["1", "张三", "董事长、总经理", "2018-05-01"]])}
      ${matrixBox("受益所有人2", ["序号", "受益所有人名称", "最终受益股份", "受益类型", "任职类型"], [
        ["1", "张三", "60.00%", "直接持股", "董事长"],
        ["2", "李四", "10.00%", "间接持股", "--"],
      ])}
      ${matrixBox("实际控制人1", ["序号", "实际控制人", "持股比例", "股权链", "来源"], [["1", "张三", "60.00%", "张三→样例科技", "官方公示"]])}
      ${matrixBox("参控股企业1", ["序号", "参控股企业名称", "投资比例", "股权链"], [["1", "样例子公司", "80.00%", "样例科技→样例子公司"]])}
      ${matrixBox("对外投资1", ["序号", "被投资企业名称", "被投资企业法人", "注册资本", "出资比例", "成立日期", "经营状态"], [["1", "被投资甲公司", "王五", "500万元", "20.00%", "2020-01-01", "存续"]])}
      ${matrixBox("分支机构1", ["序号", "企业名称", "负责人", "经营状态", "成立日期", "省份", "城市"], [["1", "样例科技郑州分公司", "赵六", "存续", "2019-02-01", "河南省", "郑州市"]])}
      ${matrixBox("变更记录1", ["序号", "变更日期", "变更项目", "变更前", "变更后"], [["1", "2024-01-01", "地址变更", "旧地址", "新地址"]])}
      ${matrixBox("网站备案1", ["序号", "网址", "域名", "网站备案/许可证号", "审核日期"], [["1", "www.example.cn", "example.cn", "豫ICP备12345678号-1", "2025-01-01"]])}
      ${matrixBox("专利信息1", ["序号", "专利名称", "申请公布号", "专利类型", "法律状态", "申请公布日"], [["1", "一种测试装置", "CN123456789A", "发明专利", "公布", "2025-02-01"]])}
      ${matrixBox("商标信息1", ["序号", "商标名称", "注册号", "分类", "申请日期"], [["1", "样例", "12345678", "9类", "2020-01-01"]])}
      ${matrixBox("被执行人1", ["序号", "案号", "执行法院", "执行标的", "立案日期"], [["1", "(2025)豫01执1号", "郑州市中级人民法院", "10万元", "2025-03-01"]])}
      ${matrixBox("裁判文书1", ["序号", "文书名称", "案件编号", "案件身份", "执行法院", "发布日期"], [["1", "样例民事判决书", "(2025)豫01民初1号", "被告", "郑州市中级人民法院", "2025-04-01"]])}
      ${matrixBox("股权出质1", ["序号", "登记编号", "出质人", "出质标的", "质权人", "出质股权数额", "设立登记日期", "状态"], [["1", "REG001", "样例科技", "被投资甲公司股权", "某银行", "100万元", "2024-06-01", "有效"]])}
      ${matrixBox("融资信息1", ["序号", "融资方简称", "融资轮次", "公司估值", "披露日期", "事件日期", "事件标题"], [["1", "样例科技", "A轮", "1亿元", "2024-05-01", "2024-04-30", "样例科技获A轮融资"]])}
    </body></html>
  `;
  return new JSDOM(html, { url: "https://zsk-cmis.cicpa.org.cn/companylibrarynew/company/librarypublic/company.html?orgid=T000000001" }).window
    .document;
}

describe("CICPA / THS snapshot extractor", () => {
  it("extracts core fields, modules, provenance and current contacts from the same-origin iframe document", () => {
    const frame = createCicpaFrameDocument();
    const capture = extractCicpaFieldsFromFrame(frame, {
      capturedAt: 1700000000000,
      sourceUrl: "https://zsk-cmis.cicpa.org.cn/companylibrarynew/#/snapshot?type=companydetail&orgid=T000000001",
      sourceFrameUrl: "https://zsk-cmis.cicpa.org.cn/companylibrarynew/company/librarypublic/company.html?orgid=T000000001",
      orgId: "T000000001",
    });

    expect(capture).toMatchObject({
      id: "cicpa-T000000001",
      source: "cicpa",
      companyName: "样例科技股份有限公司",
      creditCode: "91410000SYNTHETIC01",
      legalRepresentative: "张三",
      status: "存续",
      establishmentDate: "2018-05-01",
      registeredCapital: "1000万元人民币",
      companyType: "股份有限公司",
      website: "https://www.example.cn",
      address: "河南省郑州市金水区样例路8号",
      capturedAt: 1700000000000,
    });
    expect(capture.phones).toEqual(["13800000001", "0371-88880000"]);
    expect(capture.emails).toEqual(["contact@example.cn", "legal@example.cn"]);
    expect(capture.shareholderDetails?.map((item) => item.name)).toEqual(["张三", "乙投资有限公司"]);
    expect(capture.executives).toEqual([{ name: "张三", role: "董事长、总经理" }]);
    expect(capture.actualControllers?.map((item) => item.name)).toEqual(["张三"]);
    expect(capture.beneficialOwners?.map((item) => item.name)).toEqual(["张三", "李四"]);
    expect(capture.outboundInvestments?.map((item) => item.companyName)).toEqual(["被投资甲公司", "样例子公司"]);
    expect(capture.branches?.[0]).toMatchObject({ name: "样例科技郑州分公司", manager: "赵六", status: "存续" });
    expect(capture.changeRecords).toEqual([
      { date: "2024-01-01", item: "地址变更", before: "旧地址", after: "新地址" },
    ]);
    expect(capture.websiteRecords?.[0]).toMatchObject({
      domain: "example.cn",
      icpNumber: "豫ICP备12345678号-1",
    });
    expect(capture.intellectualPropertyRecords?.map((item) => `${item.kind}:${item.identifier}`)).toEqual([
      "trademark:12345678",
      "patent:CN123456789A",
    ]);
    expect(capture.judicialRecords?.map((item) => item.category)).toEqual(["被执行人", "裁判文书"]);
    expect(capture.guaranteeRecords?.[0]).toMatchObject({
      kind: "equityPledge",
      party: "样例科技",
      counterparty: "某银行",
    });
    expect(capture.financingRecords?.[0]).toMatchObject({
      round: "A轮",
      title: "样例科技获A轮融资",
    });
    expect(capture.moduleStatus?.shareholders).toMatchObject({
      state: "loaded",
      expected: 2,
      collected: 2,
    });
  });
});
