import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { vi } from "vitest";
import { collectRiskbirdPersonnelChanges, extractRiskbirdCompany } from "../../src/content/riskbirdExtractor";

function fixtureDocument(filename: string): Document {
  const html = readFileSync(resolve(process.cwd(), "tests", "fixtures", filename), "utf8");
  return new JSDOM(html, { url: "https://www.riskbird.com/ent/1234567890abcdef" }).window.document;
}

describe("extractRiskbirdCompany", () => {
  it("extracts core company fields from a Riskbird detail fixture", () => {
    const capture = extractRiskbirdCompany(fixtureDocument("riskbird-company-page.html"));

    expect(capture.companyName).toBe("上海云合数据科技有限公司");
    expect(capture.shortName).toBe("云合数据");
    expect(capture.status).toBe("存续");
    expect(capture.legalRepresentative).toBe("陈明");
    expect(capture.address).toContain("科苑路88号");
    expect(capture.email).toBe("Contact@YunHeData.CN");
    expect(capture.sourceUrl).toBe("https://www.riskbird.com/ent/1234567890abcdef");
  });

  it("includes visible and expanded more phone numbers", () => {
    const capture = extractRiskbirdCompany(fixtureDocument("riskbird-company-page.html"));

    expect(capture.phones).toEqual(["021-5896-1234", "13800138000"]);
    expect(capture.warnings).not.toContain("电话更多未展开");
  });

  it("extracts executives and roles", () => {
    const capture = extractRiskbirdCompany(fixtureDocument("riskbird-company-page.html"));

    expect(capture.executives).toEqual([
      { name: "陈明", role: "执行董事" },
      { name: "李娟", role: "监事" },
      { name: "王磊", role: "经理" },
    ]);
  });

  it("extracts establishment date from legacy field rows", () => {
    const document = new JSDOM(
      `
      <h1>成立日期测试有限公司</h1>
      <div class="field-row"><span class="label">经营状态</span><span class="value">在营</span></div>
      <div class="field-row"><span class="label">成立日期</span><span class="value">2013-05-06</span></div>
      <div class="field-row"><span class="label">电话</span><span class="value">13800000009</span></div>
      <div class="field-row"><span class="label">邮箱</span><span class="value">test@example.com</span></div>
      `,
      { url: "https://www.riskbird.com/ent/legacy-establishment-date" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.establishmentDate).toBe("2013-05-06");
  });

  it("handles individual-business page: operator, status 其他, 经营异常 tag, explicit empty fields and duplicated address prefix", () => {
    const document = new JSDOM(
      `
      <div class="info-basic-content">
        <div class="info-basic-name">
          <div class="xs-clip-text xs-clip-on info-basic-grow-bold">开封市测试百货商行
            <div class="popover-box"><div class="popover-tag"><span class="before-text">其他</span></div></div>
            <span class="new-clip-btn">复制</span>
          </div>
        </div>
        <div class="info-basic-tags">
          <div class="popover-tag">个体工商户</div>
          <div class="red popover-tag"><span class="before-text">经营异常</span></div>
        </div>
        <div class="info-basic-table">
          <div class="info-basic-grow">经营者： 测试经营者</div>
          <div class="info-basic-grow">邮箱： 暂无</div>
          <div class="info-basic-grow">官网： www.example-shop.cn</div>
        </div>
        <table><tbody>
          <tr><th>注册地址</th><td>河南省开封市金明区河南省开封市金明区杏花营农场农垦路013号复制</td></tr>
        </tbody></table>
        <p>高级职员 0</p>
      </div>
      `,
      { url: "https://www.riskbird.com/ent/individual-business.html" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.legalRepresentative).toBe("测试经营者");
    expect(capture.status).toBe("其他");
    expect(capture.statusAttention).toMatchObject({ kind: "abnormal", label: "经营异常" });
    expect(capture.website).toBe("www.example-shop.cn");
    expect(capture.address).toBe("河南省开封市金明区杏花营农场农垦路013号");
    expect(capture.emptyFields).toEqual(expect.arrayContaining(["email", "executives"]));
    expect(capture.missingFields).not.toContain("legalRepresentative");
    expect(capture.missingFields).not.toContain("status");
    expect(capture.missingFields).not.toContain("email");
    expect(capture.missingFields).not.toContain("executives");
  });

  it("records missing fields and warns when more phones are not expanded", () => {
    const document = new JSDOM(
      `
      <h1 data-riskbird-field="companyName">缺字段测试有限公司</h1>
      <div class="field-row"><span class="label">电话</span><span class="value">021-00000000 更多</span></div>
      `,
      { url: "https://www.riskbird.com/ent/missing-fields" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.missingFields).toEqual(
      expect.arrayContaining(["status", "legalRepresentative", "address", "email", "executives"]),
    );
    expect(capture.warnings).toContain("电话更多未展开");
  });

  it("parses period-separated status dates like 2024.03.15", () => {
    const document = new JSDOM(
      `<h1 data-riskbird-field="companyName">点号日期测试有限公司</h1>
       <div class="field-row"><span class="label">登记状态</span><span class="value">注销 2024.03.15</span></div>`,
      { url: "https://www.riskbird.com/ent/period-date" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.statusAttention?.kind).toBe("cancellation");
    expect(capture.statusAttention?.date).toBe("2024-03-15");
  });

  it("recognizes 撤销 registration as high-attention status", () => {
    const document = new JSDOM(
      `<h1 data-riskbird-field="companyName">撤销测试有限公司</h1>
       <div class="field-row"><span class="label">登记状态</span><span class="value">撤销登记</span></div>`,
      { url: "https://www.riskbird.com/ent/revoked" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.statusAttention?.kind).toBe("other");
    expect(capture.statusAttention?.label).toBe("撤销");
  });

  it("extracts fields from a flattened Riskbird page without swallowing the full page text", () => {
    const document = new JSDOM(
      `
      <main>
        <div>
          查公司查老板查风险查文书查关系
          河南秋获实业有限公司 在营复制点击复制 添加收藏
          法定代表人: 李剑波关联4家企业>
          统一社会信用代码: 91410205MA9F6W0C5B复制点击复制
          电话: 13723231239 更多 2复制点击复制
          邮箱: 13723231239@163.com 复制点击复制
          官网: 暂无
          地址:河南省开封市禹王台区农机岗公园路南段5号院复制点击复制
          工商信息
          统一社会信用代码 91410205MA9F6W0C5B复制点击复制
          企业名称 河南秋获实业有限公司复制点击复制
          法定代表人 李李剑波关联4家企业>
          经营状态 在营成立日期 2020-05-28复制点击复制
          注册地址 河南省开封市禹王台区农机岗公园路南段5号院复制点击复制
          高级职员 序号人员姓名职位直接持股比例
          1李剑波执行董事
          2王某监事
          客服电话:18911918041 沪ICP备2024072931号-5
        </div>
      </main>
      `,
      { url: "https://www.riskbird.com/ent/%E6%B2%B3%E5%8D%97%E7%A7%8B%E8%8E%B7.html?entid=eBydgyXP19LQ" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.companyName).toBe("河南秋获实业有限公司");
    expect(capture.status).toBe("在营");
    expect(capture.legalRepresentative).toBe("李剑波");
    expect(capture.address).toBe("河南省开封市禹王台区农机岗公园路南段5号院");
    expect(capture.email).toBe("13723231239@163.com");
    expect(capture.phones).toEqual(["13723231239"]);
    expect(capture.phones).not.toContain("18911918041");
    expect(capture.legalRepresentative?.length).toBeLessThan(10);
  });

  it("uses the value cell next to 经营状态 instead of an earlier legal-representative cell", () => {
    const document = new JSDOM(
      `
      <h1>河南秋获实业有限公司</h1>
      <table>
        <tr>
          <td>法定代表人</td>
          <td><a>李李剑波关联4家企业&gt;</a></td>
          <td>经营状态</td>
          <td class="xs-descriptions-td-box"><span>在营</span></td>
        </tr>
      </table>
      <div class="field-row"><span class="label">电话</span><span class="value">13723231239</span></div>
      <div class="field-row"><span class="label">邮箱</span><span class="value">13723231239@163.com</span></div>
      <div class="field-row"><span class="label">注册地址</span><span class="value">河南省开封市禹王台区农机岗公园路南段5号院</span></div>
      `,
      { url: "https://www.riskbird.com/ent/status-cell" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.status).toBe("在营");
    expect(capture.legalRepresentative).toBe("李剑波");
  });

  it("rejects person-link text as status and falls back to 工商信息经营状态", () => {
    const document = new JSDOM(
      `
      <h1>河南秋获实业有限公司</h1>
      <div><span>企业状态</span><a>李李剑波关联4家企业&gt;</a></div>
      <section>工商信息 企业名称 河南秋获实业有限公司复制点击复制 法定代表人 李李剑波关联4家企业&gt; 经营状态 在营成立日期 2020-05-28复制点击复制</section>
      <div class="field-row"><span class="label">电话</span><span class="value">13723231239</span></div>
      <div class="field-row"><span class="label">邮箱</span><span class="value">13723231239@163.com</span></div>
      <div class="field-row"><span class="label">注册地址</span><span class="value">河南省开封市禹王台区农机岗公园路南段5号院</span></div>
      `,
      { url: "https://www.riskbird.com/ent/status-fallback" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.status).toBe("在营");
  });

  it("includes phone numbers from the expanded 更多 phone popover", async () => {
    const dom = new JSDOM(
      `
      <h1>河南秋获实业有限公司</h1>
      <div class="field-row"><span class="label">经营状态</span><span class="value">在营</span></div>
      <div class="field-row"><span class="label">电话</span><span class="value">13723231239 <button id="more-phone">更多 2</button></span></div>
      <div class="field-row"><span class="label">邮箱</span><span class="value">13723231239@163.com</span></div>
      <div class="field-row"><span class="label">注册地址</span><span class="value">河南省开封市禹王台区农机岗公园路南段5号院</span></div>
      `,
      { url: "https://www.riskbird.com/ent/more-phone" },
    );
    const document = dom.window.document;
    document.getElementById("more-phone")?.addEventListener("click", () => {
      const popover = document.createElement("div");
      popover.className = "el-popover";
      popover.textContent = "13723231239 13295086195";
      document.body.appendChild(popover);
    });
    const module = (await import("../../src/content/riskbirdExtractor")) as unknown as {
      expandRiskbirdPhoneMenus?: (document: Document, waitMs?: number) => Promise<void>;
    };

    expect(typeof module.expandRiskbirdPhoneMenus).toBe("function");
    await module.expandRiskbirdPhoneMenus?.(document, 0);
    const capture = extractRiskbirdCompany(document);

    expect(capture.phones).toEqual(["13723231239", "13295086195"]);
    expect(capture.warnings).not.toContain("电话更多未展开");
  });

  it("does not include account or member phone numbers from unrelated existing popovers", async () => {
    const dom = new JSDOM(
      `
      <h1>河南秋获实业有限公司</h1>
      <div class="member-menu">会员19283587943 <span>更多</span></div>
      <div class="el-popover">会员 19283587943 查询导出记录</div>
      <div class="field-row"><span class="label">经营状态</span><span class="value">在营</span></div>
      <div class="field-row"><span class="label">电话</span><span class="value">13723231239 <button id="more-phone">更多 2</button></span></div>
      <div class="field-row"><span class="label">邮箱</span><span class="value">13723231239@163.com</span></div>
      <div class="field-row"><span class="label">注册地址</span><span class="value">河南省开封市禹王台区农机岗公园路南段5号院</span></div>
      `,
      { url: "https://www.riskbird.com/ent/member-phone" },
    );
    const document = dom.window.document;
    document.getElementById("more-phone")?.addEventListener("click", () => {
      const popover = document.createElement("div");
      popover.className = "el-popover";
      popover.textContent = "13723231239 13295086195";
      document.body.appendChild(popover);
    });
    const module = (await import("../../src/content/riskbirdExtractor")) as unknown as {
      expandRiskbirdPhoneMenus?: (document: Document, waitMs?: number) => Promise<void>;
    };

    await module.expandRiskbirdPhoneMenus?.(document, 0);
    const capture = extractRiskbirdCompany(document);

    expect(capture.phones).toEqual(["13723231239", "13295086195"]);
    expect(capture.phones).not.toContain("19283587943");
  });

  it("expands more phones when the Riskbird popover is triggered by hover", async () => {
    const dom = new JSDOM(
      `
      <h1>河南秋获实业有限公司</h1>
      <div class="field-row"><span class="label">经营状态</span><span class="value">在营</span></div>
      <div class="field-row"><span class="label">电话</span><span class="value">13723231239 <span id="more-phone">更多 2</span></span></div>
      <div class="field-row"><span class="label">邮箱</span><span class="value">13723231239@163.com</span></div>
      <div class="field-row"><span class="label">注册地址</span><span class="value">河南省开封市禹王台区农机岗公园路南段5号院</span></div>
      `,
      { url: "https://www.riskbird.com/ent/hover-phone" },
    );
    const document = dom.window.document;
    document.getElementById("more-phone")?.addEventListener("mouseenter", () => {
      const popover = document.createElement("div");
      popover.className = "el-popover";
      popover.textContent = "13723231239 13295086195";
      document.body.appendChild(popover);
    });
    const module = (await import("../../src/content/riskbirdExtractor")) as unknown as {
      expandRiskbirdPhoneMenus?: (document: Document, waitMs?: number) => Promise<void>;
    };

    await module.expandRiskbirdPhoneMenus?.(document, 0);
    const capture = extractRiskbirdCompany(document);

    expect(capture.phones).toEqual(["13723231239", "13295086195"]);
    expect(capture.warnings).not.toContain("电话更多未展开");
  });

  it("reads a pre-rendered phone popover after it becomes visible", async () => {
    const dom = new JSDOM(
      `
      <h1>河南秋获实业有限公司</h1>
      <div class="field-row"><span class="label">经营状态</span><span class="value">在营</span></div>
      <div class="field-row"><span class="label">电话</span><span class="value">13723231239 <span id="more-phone">更多 2</span></span></div>
      <div class="field-row"><span class="label">邮箱</span><span class="value">13723231239@163.com</span></div>
      <div class="field-row"><span class="label">注册地址</span><span class="value">河南省开封市禹王台区农机岗公园路南段5号院</span></div>
      <div id="phone-popover" class="el-popover" style="display: none;">13723231239 13295086195</div>
      `,
      { url: "https://www.riskbird.com/ent/pre-rendered-phone" },
    );
    const document = dom.window.document;
    document.getElementById("more-phone")?.addEventListener("mouseenter", () => {
      const popover = document.getElementById("phone-popover");
      if (popover) {
        popover.style.display = "block";
      }
    });
    const module = (await import("../../src/content/riskbirdExtractor")) as unknown as {
      expandRiskbirdPhoneMenus?: (document: Document, waitMs?: number) => Promise<void>;
    };

    await module.expandRiskbirdPhoneMenus?.(document, 0);
    const capture = extractRiskbirdCompany(document);

    expect(capture.phones).toEqual(["13723231239", "13295086195"]);
    expect(capture.warnings).not.toContain("电话更多未展开");
  });

  it("ignores non-phone numeric identifiers that start with 0", async () => {
    const dom = new JSDOM(
      `
      <h1>开封邦健医疗设备有限公司</h1>
      <div class="field-row"><span class="label">经营状态</span><span class="value">存续</span></div>
      <div class="field-row"><span class="label">电话</span><span class="value">13353787886 <span id="more-phone">更多 2</span></span></div>
      <div class="field-row"><span class="label">邮箱</span><span class="value">test@example.com</span></div>
      <div class="field-row"><span class="label">注册地址</span><span class="value">河南省开封市</span></div>
      <div id="phone-popover" class="el-popover" style="display: none;">13353787886 17769593577 编号023083905</div>
      `,
      { url: "https://www.riskbird.com/ent/bangjian-phone" },
    );
    const document = dom.window.document;
    document.getElementById("more-phone")?.addEventListener("mouseenter", () => {
      const popover = document.getElementById("phone-popover");
      if (popover) {
        popover.style.display = "block";
      }
    });
    const module = (await import("../../src/content/riskbirdExtractor")) as unknown as {
      expandRiskbirdPhoneMenus?: (document: Document, waitMs?: number) => Promise<void>;
    };

    await module.expandRiskbirdPhoneMenus?.(document, 0);
    const capture = extractRiskbirdCompany(document);

    expect(capture.phones).toEqual(["13353787886", "17769593577"]);
    expect(capture.phones).not.toContain("023083905");
  });

  it("cleans Ha jia page person, address, and phone false positives", async () => {
    const dom = new JSDOM(
      `
      <h1>河南省豪佳商贸有限公司</h1>
      <div class="field-row"><span class="label">经营状态</span><span class="value">存续</span></div>
      <div class="field-row"><span class="label">法定代表人</span><span class="value"><a href="/person/e1OkmmMRms13.html?personName=李剑波"><span>李李剑波家家直接关联企业</span></a></span></div>
      <div class="field-row"><span class="label">注册地址</span><span class="value">开封市顺河区宋门关大街18号复制点击复制</span></div>
      <div class="field-row"><span class="label">邮箱</span><span class="value">test@example.com</span></div>
      <div class="field-row"><span class="label">电话</span><span class="value">13693895276 <span id="more-phone">更多 4</span></span></div>
      <div id="phone-popover" class="el-popover" style="display: none;">019-10-11 14102033175 13693895276 15137897980 13723231239 0371-27897396</div>
      `,
      { url: "https://www.riskbird.com/ent/haojia-phone" },
    );
    const document = dom.window.document;
    document.getElementById("more-phone")?.addEventListener("mouseenter", () => {
      const popover = document.getElementById("phone-popover");
      if (popover) {
        popover.style.display = "block";
      }
    });
    const module = (await import("../../src/content/riskbirdExtractor")) as unknown as {
      expandRiskbirdPhoneMenus?: (document: Document, waitMs?: number) => Promise<void>;
    };

    await module.expandRiskbirdPhoneMenus?.(document, 0);
    const capture = extractRiskbirdCompany(document);

    expect(capture.legalRepresentative).toBe("李剑波");
    expect(capture.address).toBe("开封市顺河区宋门关大街18号");
    expect(capture.phones).toEqual(["13693895276", "15137897980", "13723231239", "0371-27897396"]);
    expect(capture.phones).not.toContain("019-10-11");
    expect(capture.phones).not.toContain("14102033175");
  });

  it("extracts Ha jia cancellation date, more emails, clean legal representative, and shareholders", async () => {
    const dom = new JSDOM(
      `
      <h1>河南省豪佳商贸有限公司</h1>
      <div class="discarded-wrap orange">该企业已于 2019-10-11 注销</div>
      <div class="field-row"><span class="label">经营状态</span><span class="value">注销</span></div>
      <div class="field-row"><span class="label">法定代表人</span><span class="value"><a href="/person/e1OkmmMRms13.html?personName=李剑波"><span>李剑波 4家</span></a></span></div>
      <div class="field-row"><span class="label">邮箱</span><span class="value">641079312@QQ.COM <span id="more-email">更多 3</span></span></div>
      <table>
        <thead>
          <tr><th>序号</th><th>股东名称</th><th>出资比例</th><th>认缴出资额</th></tr>
        </thead>
        <tbody>
          <tr><td>1</td><td><a href="/person/e1OkmmMRms13.html?personName=李剑波"><span>李</span><span>李剑波</span><span>4家</span></a></td><td>60%</td><td>312万元人民币</td></tr>
          <tr><td>2</td><td><a href="/person/sZTEHcjmGIs.html?personName=刘亚超"><span>刘</span><span>刘亚超</span><span>4家</span></a></td><td>40%</td><td>208万元人民币</td></tr>
        </tbody>
      </table>
      <div id="email-popover" class="el-popover" style="display: none;">641079312@QQ.COMcjz6988@qq.comCJZ6988@163.com</div>
      `,
      { url: "https://www.riskbird.com/ent/haojia-email-shareholders" },
    );
    const document = dom.window.document;
    document.getElementById("more-email")?.addEventListener("mouseenter", () => {
      const popover = document.getElementById("email-popover");
      if (popover) {
        popover.style.display = "block";
      }
    });
    const module = (await import("../../src/content/riskbirdExtractor")) as unknown as {
      expandRiskbirdPhoneMenus?: (document: Document, waitMs?: number) => Promise<void>;
    };

    await module.expandRiskbirdPhoneMenus?.(document, 0);
    const capture = extractRiskbirdCompany(document);

    expect(capture.legalRepresentative).toBe("李剑波");
    expect(capture.status).toBe("注销");
    expect(capture.statusAttention).toMatchObject({
      kind: "cancellation",
      date: "2019-10-11",
      label: "注销",
    });
    expect(capture.email).toBe("641079312@QQ.COM");
    expect(capture.emails).toEqual(["641079312@QQ.COM", "cjz6988@qq.com", "CJZ6988@163.com"]);
    expect(capture.shareholders).toEqual(["李剑波", "刘亚超"]);
  });

  it("extracts senior executives from the 高级职员 table by 人员姓名 and 职位 columns", () => {
    const document = new JSDOM(
      `
      <h1>河南省豪佳商贸有限公司</h1>
      <div class="field-row"><span class="label">经营状态</span><span class="value">注销</span></div>
      <div class="xs-data-module-header-title">高级职员</div>
      <table class="table-box">
        <thead>
          <tr><th>序号</th><th>人员姓名</th><th>职位</th><th>直接持股比例</th></tr>
        </thead>
        <tbody>
          <tr><td>1</td><td><a href="/person/e1OkmmMRms13.html?personName=李剑波"><span>李剑波</span><span>4家&gt;</span></a></td><td>执行董事兼总经理</td><td>60%</td></tr>
          <tr><td>2</td><td><a href="/person/sZTEHcjmGIs.html?personName=刘亚超"><span>刘亚超</span><span>4家&gt;</span></a></td><td>监事</td><td>40%</td></tr>
        </tbody>
      </table>
      `,
      { url: "https://www.riskbird.com/ent/haojia-executives" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.executives).toEqual([
      { name: "李剑波", role: "执行董事兼总经理" },
      { name: "刘亚超", role: "监事" },
    ]);
  });

  it("extracts Muchong shareholders and executives with recognized table headers", () => {
    const document = new JSDOM(
      `
      <h1>河南木虫公寓管理有限公司</h1>
      <table class="table-box">
        <thead>
          <tr><th>序号</th><th>股东名称</th><th>认缴出资比例</th><th>认缴出资额（万元）</th><th>认缴出资日期</th></tr>
        </thead>
        <tbody>
          <tr><td>1</td><td><a href="/person/sZTEHcjmGIs.html?personName=张朝朋">张朝朋<span>4家</span></a></td><td>51.00%</td><td>255.51</td><td>2067-03-03</td></tr>
          <tr><td>2</td><td><a href="/person/EYFPrk4EXJx.html?personName=杨辉">杨辉<span>10家</span></a></td><td>19.00%</td><td>95.19</td><td>2067-03-03</td></tr>
          <tr><td>3</td><td><a href="/person/eIrfhxQwjQts.html?personName=胡宇航">胡宇航<span>3家</span></a></td><td>15.00%</td><td>75.15</td><td>2067-03-03</td></tr>
          <tr><td>4</td><td><a href="/person/epcA7RIIUbTY.html?personName=王俊杰">王俊杰<span>5家</span></a></td><td>15.00%</td><td>75.15</td><td>2067-03-03</td></tr>
        </tbody>
      </table>
      <table class="table-box">
        <thead>
          <tr><th>序号</th><th>人员姓名</th><th>职位</th><th>直接持股比例</th></tr>
        </thead>
        <tbody>
          <tr><td>1</td><td><a href="/person/sZTEHcjmGIs.html?personName=张朝朋">张朝朋<span>4家</span></a></td><td>执行董事兼总经理</td><td>51%</td></tr>
          <tr><td>2</td><td><a href="/person/EYFPrk4EXJx.html?personName=杨辉">杨辉<span>10家</span></a></td><td>监事</td><td>19%</td></tr>
          <tr><td>3</td><td><a href="/person/eIrfhxQwjQts.html?personName=胡宇航">胡宇航<span>3家</span></a></td><td>财务负责人</td><td>15%</td></tr>
        </tbody>
      </table>
      `,
      { url: "https://www.riskbird.com/ent/muchong-tables" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.shareholders).toEqual(["张朝朋", "杨辉", "胡宇航", "王俊杰"]);
    expect(capture.executives).toEqual([
      { name: "张朝朋", role: "执行董事兼总经理" },
      { name: "杨辉", role: "监事" },
      { name: "胡宇航", role: "财务负责人" },
    ]);
  });

  it("prepares lazy Riskbird shareholder and executive modules before extraction", async () => {
    const dom = new JSDOM(
      `
      <main style="height: 4000px;">
        <span id="companyShareholder"></span>
        <span id="companyExecutive"></span>
      </main>
      `,
      { url: "https://www.riskbird.com/ent/muchong-lazy", pretendToBeVisual: true },
    );
    const document = dom.window.document;
    const scrolledTargets: string[] = [];
    const originalScrollIntoView = dom.window.Element.prototype.scrollIntoView;
    dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {
      scrolledTargets.push((this as Element).id);
    };
    dom.window.scrollTo = vi.fn();
    const module = (await import("../../src/content/riskbirdExtractor")) as unknown as {
      prepareRiskbirdDynamicSections?: (document: Document, waitMs?: number, settleTimeoutMs?: number) => Promise<void>;
    };

    await module.prepareRiskbirdDynamicSections?.(document, 0, 0);

    dom.window.Element.prototype.scrollIntoView = originalScrollIntoView;
    expect(scrolledTargets).toEqual(expect.arrayContaining(["companyShareholder", "companyExecutive"]));
    expect(dom.window.scrollTo).toHaveBeenCalled();
  });

  it("waits until lazy shareholder or executive tables have data after scrolling", async () => {
    vi.useFakeTimers();
    const dom = new JSDOM(
      `
      <main style="height: 4000px;">
        <span id="companyShareholder"></span>
        <table class="table-box">
          <thead><tr><th>人员姓名</th><th>职位</th></tr></thead>
          <tbody id="executive-body"></tbody>
        </table>
      </main>
      `,
      { url: "https://www.riskbird.com/ent/muchong-lazy-wait", pretendToBeVisual: true },
    );
    const document = dom.window.document;
    dom.window.Element.prototype.scrollIntoView = vi.fn();
    dom.window.scrollTo = vi.fn();
    const module = (await import("../../src/content/riskbirdExtractor")) as unknown as {
      prepareRiskbirdDynamicSections?: (document: Document, waitMs?: number, settleTimeoutMs?: number) => Promise<void>;
    };

    let resolved = false;
    const prepared = module.prepareRiskbirdDynamicSections?.(document, 0, 5000);
    prepared?.then(() => {
      resolved = true;
    });
    for (let index = 0; index < 20; index += 1) {
      await Promise.resolve();
    }
    expect(resolved).toBe(false);

    await vi.advanceTimersByTimeAsync(500);
    document.getElementById("executive-body")!.innerHTML =
      "<tr><td>李晓</td><td>财务负责人</td></tr>";
    await vi.advanceTimersByTimeAsync(250);
    await prepared;

    expect(document.querySelector("tbody tr")?.textContent).toContain("李晓");
    vi.useRealTimers();
  });

  it("extracts the new info-basic-table layout including lazy contact dialogs and entid-based id", async () => {
    const dom = new JSDOM(
      `
      <div class="info-basic-content">
        <div class="info-basic-name">
          <div class="xs-clip-text xs-clip-on info-basic-grow-bold">新结构测试有限公司
            <div class="popover-box">
              <div class="popover-tag ghost"><span class="before-text">在营</span></div>
            </div>
            <span class="new-clip-btn">复制</span>
          </div>
        </div>
        <div class="info-basic-table">
          <div class="info-basic-grow fr-row">法定代表人：
            <div class="frname-box">
              <a href="/person/t1.html?personName=王小明"><span>王小明</span></a>
              <a href="/person/t1.html?personName=王小明"><div>关联2家企业&gt;</div></a>
            </div>
          </div>
          <div class="info-basic-grow">电话：
            <div class="contact-wrap">
              <div class="contact-box">
                <span class="content-box">13800000001 <span class="contact-copy-hint">点击复制</span></span>
                <span class="more-btn" id="more-phone">更多 2</span>
                <span class="new-clip-btn">全部复制</span>
              </div>
              <div class="el-overlay" id="phone-overlay" style="display: none;">
                <div class="el-dialog"><div class="contact-table" id="phone-table"></div></div>
              </div>
            </div>
          </div>
          <div class="info-basic-grow">邮箱：
            <div class="contact-wrap">
              <div class="contact-box">
                <span class="content-box">contact@newlayout.cn <span class="contact-copy-hint">点击复制</span></span>
                <span class="more-btn" id="more-email">更多 2</span>
                <span class="new-clip-btn">全部复制</span>
              </div>
              <div class="el-overlay" id="email-overlay" style="display: none;">
                <div class="el-dialog"><div class="contact-table" id="email-table"></div></div>
              </div>
            </div>
          </div>
          <div class="info-basic-grow"><span>地址：</span><div class="xs-clip-text xs-clip-on info-basic-grow-bold">河南省新结构测试市测试路1号</div></div>
        </div>
        <table class="xs-descriptions-box">
          <tbody>
            <tr><th class="xs-descriptions-th-box">成立日期</th><td class="xs-descriptions-td-box">2015-03-20<span>复制</span></td></tr>
          </tbody>
        </table>
      </div>
      `,
      { url: "https://www.riskbird.com/ent/new-layout.html?entid=eNewLayout001" },
    );
    const document = dom.window.document;
    document.getElementById("more-phone")?.addEventListener("click", () => {
      const table = document.getElementById("phone-table");
      if (table) {
        table.innerHTML = `
          <div class="table-row table-head"><div class="col-index">序号</div><div class="col-value">电话号码</div></div>
          <div class="table-row table-body-row"><div class="col-index">1</div><div class="col-value"><span class="value-text">13800000001</span><span class="copy-btn">复制</span></div></div>
          <div class="table-row table-body-row"><div class="col-index">2</div><div class="col-value"><span class="value-text">13800000002</span><span class="copy-btn">复制</span></div></div>
          <div class="table-row table-body-row"><div class="col-index">3</div><div class="col-value"><span class="value-text">0371-88889999</span><span class="copy-btn">复制</span></div></div>
        `;
      }
      const overlay = document.getElementById("phone-overlay");
      if (overlay) {
        overlay.style.display = "block";
      }
    });
    document.getElementById("more-email")?.addEventListener("click", () => {
      const table = document.getElementById("email-table");
      if (table) {
        table.innerHTML = `
          <div class="table-row table-head"><div class="col-index">序号</div><div class="col-value">邮箱</div></div>
          <div class="table-row table-body-row"><div class="col-index">1</div><div class="col-value"><span class="value-text">contact@newlayout.cn</span><span class="copy-btn">复制</span></div></div>
          <div class="table-row table-body-row"><div class="col-index">2</div><div class="col-value"><span class="value-text">13800000001@163.com</span><span class="copy-btn">复制</span></div></div>
        `;
      }
      const overlay = document.getElementById("email-overlay");
      if (overlay) {
        overlay.style.display = "block";
      }
    });
    const module = (await import("../../src/content/riskbirdExtractor")) as unknown as {
      expandRiskbirdPhoneMenus?: (document: Document, waitMs?: number) => Promise<void>;
    };

    await module.expandRiskbirdPhoneMenus?.(document, 0);
    const capture = extractRiskbirdCompany(document);

    expect(capture.id).toBe("eNewLayout001");
    expect(capture.companyName).toBe("新结构测试有限公司");
    expect(capture.status).toBe("在营");
    expect(capture.establishmentDate).toBe("2015-03-20");
    expect(capture.legalRepresentative).toBe("王小明");
    expect(capture.phones).toEqual(["13800000001", "13800000002", "0371-88889999"]);
    expect(capture.email).toBe("contact@newlayout.cn");
    expect(capture.emails).toEqual(["contact@newlayout.cn", "13800000001@163.com"]);
    expect(capture.warnings).not.toContain("电话更多未展开");
  });

  it("extracts personnel change records from 变更信息 and ignores non-personnel rows", () => {
    const document = new JSDOM(
      `
      <div class="xs-data-module-box">
        <table class="table-box">
          <thead>
            <tr><th>序号</th><th>变更日期</th><th>变更事项</th><th>变更前</th><th>变更后</th></tr>
          </thead>
          <tbody>
            <tr><td>1</td><td>2024-06-10</td><td>财务负责人</td><td>甲 [退出]</td><td>乙 [新增]</td></tr>
            <tr><td>2</td><td>2024-06-10</td><td>主要人员变更</td><td>甲 [退出] 丙</td><td>乙 [新增] 丙</td></tr>
            <tr><td>3</td><td>2024-06-10</td><td>联络员变更</td><td>甲 [退出]</td><td>丁 [新增]</td></tr>
            <tr><td>4</td><td>2024-06-10</td><td>公司住所变更</td><td>旧地址</td><td>新地址</td></tr>
            <tr><td>5</td><td>2024-06-10</td><td>股东出资变更</td><td>投资方: 甲，出资额: 100.00万元 [退出]</td><td>投资方: 乙，出资额: 60.00万元 [新增] 投资方: 丙，出资额: 40.00万元 [新增]</td></tr>
          </tbody>
        </table>
      </div>
      `,
      { url: "https://www.riskbird.com/ent/change-table.html?entid=changeTable" },
    ).window.document;

    const capture = extractRiskbirdCompany(document);

    expect(capture.personnelChanges).toEqual([
      {
        date: "2024-06-10",
        item: "财务负责人",
        role: "财务负责人",
        before: "甲 [退出]",
        after: "乙 [新增]",
        joined: ["乙"],
        left: ["甲"],
      },
      {
        date: "2024-06-10",
        item: "主要人员变更",
        role: "主要人员",
        before: "甲 [退出] 丙",
        after: "乙 [新增] 丙",
        joined: ["乙"],
        left: ["甲"],
      },
    ]);
    expect(capture.changeRecords).toEqual([
      { date: "2024-06-10", item: "财务负责人", before: "甲 [退出]", after: "乙 [新增]" },
      { date: "2024-06-10", item: "主要人员变更", before: "甲 [退出] 丙", after: "乙 [新增] 丙" },
      { date: "2024-06-10", item: "公司住所变更", before: "旧地址", after: "新地址" },
    ]);
    expect(capture.shareholderChanges).toEqual([
      {
        date: "2024-06-10",
        item: "股东出资变更",
        before: "投资方: 甲,出资额: 100.00万元 [退出]",
        after: "投资方: 乙,出资额: 60.00万元 [新增] 投资方: 丙,出资额: 40.00万元 [新增]",
        joined: ["乙", "丙"],
        left: ["甲"],
      },
    ]);
  });

  it("collects all personnel change pages, expands folded cells and restores the first page", async () => {
    const dom = new JSDOM(
      `
      <div class="xs-data-module-box">
        <table class="table-box">
          <thead>
            <tr><th>序号</th><th>变更日期</th><th>变更事项</th><th>变更前</th><th>变更后</th></tr>
          </thead>
          <tbody id="change-body"></tbody>
        </table>
        <div class="xs-pagination-wrap">
          <ul class="el-pager">
            <li class="number is-active">1</li>
            <li class="number">2</li>
          </ul>
        </div>
      </div>
      `,
      { url: "https://www.riskbird.com/ent/change-pages.html?entid=changePages" },
    );
    const document = dom.window.document;
    const changeBody = document.getElementById("change-body")!;
    const pageHtml: Record<string, string> = {
      "1": '<tr><td>1</td><td>2023-01-01</td><td>财务负责人</td><td>乙 [退出]</td><td>甲 [新增]</td></tr>',
      "2": '<tr><td>2</td><td>2024-06-10</td><td>财务负责人</td><td><span class="folded">甲 [退出]</span><span class="td-box-more-btn">...展开</span></td><td>乙 [新增]</td></tr>',
    };
    const showPage = (page: string): void => {
      changeBody.innerHTML = pageHtml[page];
      document.querySelectorAll<HTMLElement>(".el-pager li.number").forEach((item, index) => {
        item.classList.toggle("is-active", String(index + 1) === page);
      });
      const moreButton = changeBody.querySelector<HTMLElement>(".td-box-more-btn");
      moreButton?.addEventListener("click", () => {
        const folded = changeBody.querySelector<HTMLElement>(".folded");
        if (folded) {
          folded.textContent = "甲 [退出] 丙 [退出]";
        }
      });
    };
    document.querySelectorAll<HTMLElement>(".el-pager li.number").forEach((item, index) => {
      item.addEventListener("click", () => showPage(String(index + 1)));
    });
    showPage("1");

    const collected = await collectRiskbirdPersonnelChanges(document, 0);

    expect(collected.warnings).toEqual([]);
    expect(collected.records).toHaveLength(2);
    expect(collected.records[0]).toMatchObject({
      date: "2023-01-01",
      role: "财务负责人",
      joined: ["甲"],
      left: ["乙"],
    });
    expect(collected.records[1]).toMatchObject({
      date: "2024-06-10",
      item: "财务负责人",
      before: "甲 [退出] 丙 [退出]",
      after: "乙 [新增]",
      joined: ["乙"],
      left: ["甲", "丙"],
    });
    expect(collected.changeRecords).toHaveLength(2);
    expect(document.querySelector(".el-pager li.is-active")?.textContent?.trim()).toBe("1");
    expect(collected.coverage).toMatchObject({
      state: "loaded",
      expected: null,
      collected: 2,
      pages: 2,
      visitedPages: 2,
    });
    expect(collected.coverage?.timeRange).toEqual({ start: "2023-01-01", end: "2024-06-10" });
  });
});
