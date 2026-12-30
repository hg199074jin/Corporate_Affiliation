# 77 项规则覆盖矩阵（V2.0 开发分支，2026-12-29）

> 说明：本表逐条对应冻结方案全部 77 个规则 ID（G1 20 + G2 17 + G3 16 + G4 24）。状态反映当前业务分支真实完成度；**待审阅、未最终验收**。未实现/部分实现的规则明确列出，不静默删除。

状态缩写：✅ 已实现并有自动化测试；🟡 已实现/部分实现但测试或字段覆盖不完整；⚪ 口径/降噪规则已遵守；❌ 未实现（列明原因）。

## G1（20 项）

| ID | 场景 | 实现位置与测试 | 状态 |
|---|---|---|---|
| ID01 | 同统一社会信用代码/主体重复采集去重 | 采集 USCC；session 按 id/sourceUrl/统一社会信用代码去重（不同 URL/id/曾用名同码合并更新）；session.test | ✅（曾用名独立历史追踪未做） |
| P01 | 法定代表人/负责人姓名完全一致强命中 | comparator legalRepresentative；comparator.test | ✅ |
| P02 | 任意当前职务同名强命中（含法人/董事/监事/经理/财务/联络员/股东/实控/分支负责人等） | comparePeople：legal/executives/shareholders(剔除法人机构)/实控人/受益所有人/受益股东/分支负责人/合伙人；comparator.test 补齐分支负责人/合伙人与对方董监高/股东同名匹配 | ✅ |
| P03 | 同一人多职务全部保留、N 家企业 | collectPeople 保留全部职务；historical 区间多角色合并；samePersonName 去重匹配逻辑 | ✅ |
| P04 | 共同人员比例/核心团队 | v2Rules.analyzeCommonPersonnelTeam：仅在两企业 `moduleStatus.executives.state=loaded`、`collected>=expected` 且无缺失字段、名单非空时统计共同姓名数及占较小团队比例（≥2人或占比≥50%输出 suspicious 辅助证据 commonPersonnelTeam，ruleId=P04）；partial/timeout/旧记录未证实完整性时不计算；该辅助线索不参与风险加权；v2Rules.test 覆盖完整/缺失/部分/未证实名单 | ✅ |
| P05 | 同名精确命中不要求身份 ID；同姓/拼音不命中 | legal/samePersonName 精确匹配；identityStatus=name_exact；测试覆盖 | ✅ |
| P06 | 亲属/关系仅凭可见证据 | 未实现公开证据关系抽取 | ❌ |
| C01 | 当前公开电话完全一致 | exactPhone strong；comparator.test | ✅ |
| C02 | 座机分机/部分脱敏/尾号一致（仅弱线索） | phoneTail suspicious；测试 `treats visible phone tail matches` | 🟡 未处理分机/脱敏匹配细节 |
| C03 | 连续号/同号段相似号码极弱辅助 | 未实现 | ❌ |
| C04 | 当前公开邮箱完全相同 | exactEmail strong；测试 | ✅ |
| C05 | 同一非公共企业邮箱域名（公共域名排除） | emailDomain suspicious，公共域集合排除 qq/163/gmail 等；测试覆盖 | ✅ |
| C06 | 传真/客服/招聘/官网联系方式 | 未提取该字段 | ❌ |
| A01 | 当前注册地址省市区/楼栋/房间精确一致 | addressExact + 集中注册降噪；address.test/v2Rules | ✅ |
| A02 | 注册地址与经营/通讯地址跨字段/同一仓储门店 | 提取通信地址、经营场所/经营地址并纳入跨字段地址比对（historicalAddress，fieldLabel=跨字段地址，ruleId=A02）；v2Rules.test | ✅（注册-通信跨字段已测；同一仓储/门店文本特征待扩展） |
| A03 | 同楼栋/同层/相邻门牌/同园区分层弱匹配 | address.ts hierarchy/weak 比较；comparator addressSimilarity | 🟡 层级比较已测，园区级未全覆盖 |
| A04 | 历史地址与当前/历史地址匹配并按时间展示 | extractor.addressRecords 由 current + 住所变更生成；地址类型校验排除经营范围类非地址文本并支持待核标记，合法农村/无门牌/园区地址保留；v2Rules.analyzeHistoricalAddresses 与 compareAddresses 双重校验；原始变更文本保留；提取器/规则负例与真实历史地址正例 | ✅ |
| A05 | 集中注册/产业园/托管地址降噪 | address.isCentralizedAddress 关键字识别；addressExact 降为 suspicious；测试 | 🟡 关键字清单可扩 |
| R01 | 企业状态风险与关联组合分列、按日期提示 | statusAttention 独立字段/证据；总体风险按企业对独立评分后取最高等级；同一姓名多角色、同联系方式多来源、同一有向股权边、当前/历史/跨字段同地址均按规范化事实去重，3家及以上主体簇内事实不假定适用于每一对；弱/公共字段不自动升级，仅辅助线索时明确提示「仅发现辅助线索，不构成明显关联」；状态高关注只作独立提示，永不参与关联风险升级；摘要/结论/Excel/人工排除重算统一口径，含反例测试 | ✅ |
| R02 | 同名不同信用代码不得合并；简称不作主键 | session 按同 USCC 去重；项目/批次分析以 USCC 主体键优先，无代码旧记录按规范名兼容并唯一映射；同名不同代码保持两个主体，同码曾用名合并；重复批次不产生虚假组合；session/projects 测试覆盖 | ✅ |

## G2（17 项）

| ID | 场景 | 实现位置与测试 | 状态 |
|---|---|---|---|
| H01 | 历史任职同名且区间确定重叠 | historicalOverlap strong；roleTimeline+comparator 测试 | ✅ |
| H02 | 任职日期缺失仅推断可能重叠 | historicalOverlapPossible suspicious；测试 | ✅ |
| H03 | 一方当前一方历史 / 历史非同期流动 | historicalOverlap（当前+历史交叉）与 historicalSequential（非重叠）；测试 | ✅ |
| H04 | 原股东退出/加入/互换/共同历史股东 | extractor 解析股东出资变更 `shareholderChanges`，roleTimeline 重建股东区间并与同名/同期逻辑联动；roleTimeline 单测 | 🟡 退出/加入区间已测；互换/复杂出资文本未全覆盖 |
| H05 | 采购日前 1/3/6 月关键变更时间窗 | projects.ts classifyTiming/analyzeProject timingFacts；projects.test | 🟡 仅人员/住所 retained 变更；股东/控制等未覆盖 |
| H06 | 采购后恢复/多企业同步变更 | projects.analyzeProject.synchronizedChanges：按 USCC 主体键识别同批次不同企业 31 天内同类变更事实，重复导入/保存逻辑批次先去重；未实现“恢复原状”判定 | 🟡 |
| H07 | 原企业注销后人员新设/转移/曾用名追踪 | 注销日期早于新设主体成立日时，角色区间截止注销日，保留强姓名/电话/受益所有人线索但改述为注销前留存/存续期不重叠/可能承接需核实，不认定承接或同一控制；即使当前同名已匹配也补H07 historicalSequential线索；吊销不自动推定终止；曾用名自动追踪未做 | 🟡 |
| H08 | 采购日回溯：标注当日有效/非同期/仅当前/未知 | purchaseTiming.evaluateEvidenceAtPurchase：按证据类型、roleTimeline区间、采集日与采购日输出 valid/possible/sequential/current_only/unknown；缺主体unknown、历史先于同日快照、未来日不无限延伸、不完整变更历史降低确定性；项目 purchaseFindings/Excel说明；真实项目数据/旧记录残余待最终验收 | 🟡 工程实现已测，实务数据终端验收未完成 |
| Y01 | 主页电话覆盖优先，按需年报历史值 | 默认采主页电话；年报按需未实现；年报链接元数据已采 | 🟡 |
| Y02 | 主页邮箱覆盖优先，按需年报历史值 | 同上 | 🟡 |
| Y03 | 主页地址/网站优先，按需年报补查 | 同上 | 🟡 |
| Y04 | 主页与年报重复字段去重 | 不自动采集年报，故重复采集已避免；按需合并未实现 | 🟡 |
| Y05 | 主页未覆盖年报独有参保等按需补查 | 未实现年报详情打开解析 | ❌ |
| T01 | 集中成立/字号近似/登记机关/资本相同弱辅助 | 未实现 | ❌ |
| T02 | 非通用经营范围高度相似/采购前新增 | 抽取 businessScope，过滤通用表述后对非通用片段计算 Jaccard（≥0.6 且共同片段≥2）输出弱辅助 suspicious，ruleId=T02；采购前同步新增未实现 | 🟡 |
| T03 | 异常移出/住所人员突变的采购前后提示 | projects timingFacts 对 retained 变更给出时间窗事实；不推定违法 | 🟡 |
| T04 | 同一代办/税务/审计/模板仅提示公共服务 | 未实现 | ❌ |

## G3（16 项）

| ID | 场景 | 实现位置与测试 | 状态 |
|---|---|---|---|
| E01 | 直接持股/反向/交叉持股 | v2Rules.analyzeEquityAndControl：股东明细/对外投资直接持股；v2Rules.test | ✅（直接方向；交叉以多条边表达） |
| E02 | 共同自然人股东姓名一致，区分小股东/控制 | comparePeople shareholders 同名强命中；持股比例分层未专门降级 | 🟡 |
| E03 | 共同法人股东按名称/标识核对 | v2Rules commonCorporateShareholder（仅同行法人股东） | 🟡 未用 USCC 交叉核对 |
| E04 | 共同控股股东/母公司/同集团控制链 | v2Rules commonControl（双方≥50%）+ group 同名；v2Rules.test 含集团代码但未单测 | 🟡 |
| E05 | 直接/间接控制路径与算法展示 | v2Rules `analyzeMultiHopEquityPaths`：捕获企业间 2-4 层股东/对外投资路径，输出 equityPath（不把乘积等同控制）；v2Rules 多跳测试 | 🟡 捕获企业内多跳已测；外部主体穿透/环路未全 |
| E06 | 网页披露同一实际控制人 | v2Rules commonController 仅在双方均明确披露同名实际控制人时生成；跨角色同名不冒充 E06，保留 P02 并说明双方角色；v2Rules.test 正反例 | ✅ |
| E07 | 网页披露同一最终受益人，实控人与受益人分列 | beneficialOwners/beneficialShareholders 提取；双方均披露相同受益所有人才生成 commonBeneficialOwner；与 E06 同姓名按一个身份事实计分；v2Rules.test | ✅ |
| E08 | 总公司与分支机构/多个分支 | branches 提取 + branchRelation；v2Rules.test（修复 equityDraft 误用 equityDirect kind） | ✅ |
| E09 | 历史直接持股/共同股东/控制/恢复 | 历史股东区间经 shareholderChanges + roleTimeline 进入同名/同期比对；历史控制/恢复未实现 | 🟡 历史股东退出/加入已实现，控制与恢复未覆盖 |
| E10 | 共同对外投资第三方/A→C→B | commonInvestment 共同第三方；捕获企业间 A→C→B 由 analyzeMultiHopEquityPaths 输出；测试 | 🟡 外部未捕获中间主体路径仍不可见 |
| E11 | 合伙/GP/委派代表/份额重合 | partners 提取 + commonPartner（suspicious，不当然共同控制）；v2Rules.test；仍无真实合伙样本 | 🟡 代码/测试已补，真实样本待验 |
| E12 | 同一 GP 不等同共同实控 | commonPartner 为 suspicious，描述明示不等同控制 | ⚪ |
| E13 | 一致行动/代持等公开证据 | 未抽取 | ❌ |
| E14 | 合并/资产转让/前后身 | 未实现 | ❌ |
| E15 | 股权出质/担保/融资借贷（角色区分） | 未提取该表 | ❌ |
| E16 | 上层法人/合伙穿透与待核实链 | 捕获企业间多层法人股东/投资路径可展示并标待核实；外部主体未采集，不能完整穿透 | 🟡 |

## G4（24 项）

| ID | 场景 | 实现位置与测试 | 状态 |
|---|---|---|---|
| I01 | A/B 关键人员共投或任职于 C | 仅共同对外投资；第三方任职共享未实现 | 🟡 |
| I02 | 经中间主体共同投资/控制/任职联系 | 未实现跨层 | ❌ |
| I03 | 共同任职/投资于已注销/存续第三方 | 未实现 | ❌ |
| I04 | 同一清算组成员/负责人 | 未实现 | ❌ |
| I05 | 共同实控/受益人/投资平台/分支及跨层图谱 | commonController/commonBeneficialOwner/commonInvestment/branch 证据+关系图谱；跨层路径未实现 | 🟡 |
| I06 | 跨 N 个询价企业形成关联簇 | 项目批次统计+关系图谱（单次记录）；无跨批次实体聚类 | 🟡 |
| I07 | 共同持有/转让资产、知识产权、经营资源 | 未实现 | ❌ |
| B01 | 同一具体招投标项目/候选名单 | 招投标提取保存公告ID/详情链接/原始行；commonBidding 仅标题+招标方+日期时明示「相似候选、未核实同一公告」（low confidence），真实公告ID/详情页一致且双方角色披露才提升为同一公告（high confidence），不推定为串标；v2Rules/提取器测试覆盖候选与确证反例 | ✅ |
| B02 | 重复供应商组合/固定成交/陪跑/轮流成交 | projects fixedCombinations ≥2 次统计 + fixedCombinationAlerts ≥3 次提示；项目面板展示；成交/陪跑/轮流模式未实现 | 🟡 |
| B03 | 招投标公开联系人跨企业重合 | 未抓公告详情联系人 | ❌ |
| B04 | 共同专利/软著/商标/许可转让 | 未提取知识产权表 | ❌ |
| B05 | 专利发明人/技术骨干重合 | 未实现 | ❌ |
| B06 | 行政许可/资质证书编号重复/持证人员流动 | administrativeLicenses + qualificationCertificates 分别提取并防误归；commonLicense 覆盖相同行政许可证号及相同资质证书号 suspicious，sourceRefs 保留对应模块/原始记录/年份并提示核实证书主体与有效期；持证人员流动仍未实现 | 🟡 证书编号重复已做，人员流动未做 |
| B07 | 招聘联系方式/地址/职位相似 | recruitmentRecords 提取（职位/发布日期/薪资/经验/办公地点/内容）并分页；commonRecruitment：招聘电话/邮箱一致或同非通用办公地点且职位相同/包含（排除普工等通用岗位）为 suspicious 弱辅助；refs 保留模块/原始招聘行/年份；含通用岗位负例 | 🟡 工程实现+自动化测试，真实招聘表字段/角色验收待复验 |
| B08 | 网站/域名/ICP/公众号/店铺主体交叉 | 基本信息官网字段提取；commonWebsite 对官网规范化 host 一致输出 suspicious/low（忽略公共平台域名），B08；ICP/公众号/店铺主体未实现 | 🟡 官网域名已做，其他主体交叉未做 |
| B09 | 共用网站/集团兄弟/联合体/渠道 | 未实现 | ❌ |
| B10 | 共同担保/质押/动产抵押/融资关系 | 未提取 | ❌ |
| B11 | 司法/监管文书披露人员/业务/资金混同 | 未提取司法文书 | ❌ |
| B12 | 共同诉讼/处罚/同一代理律师 | 未实现 | ❌ |
| B13 | 裁判文书关联交易/委托经营/混同用工 | 未实现 | ❌ |
| B14 | 处罚/判决历史共同串标 | 未实现 | ❌ |
| B15 | 资质/业绩/团队/地址重复 | 未实现 | ❌ |
| B16 | 新闻/宣传互认关联/共同品牌/展位 | 未实现 | ❌ |
| B17 | 同服务器/CDN/IP/公共邮箱域/模板不独立命中 | 公共邮箱域明确不命中；其他字段未采集、不存在误加分 | ⚪ |

## 统计

- ✅ 已实现并测试：22 项。
- 🟡 部分实现/覆盖有限或测试/真实验收不足：29 项。
- ⚪ 口径/降噪已遵守：2 项（E12,B17）。
- ❌ 未实现：24 项，主要因未验证字段/年报按需/司法文本/多层穿透等需继续开发。

> 统计口径：按77行逐行末列状态统计（跨行注记不重复计）。✅仅表示工程代码与自动化测试通过；真实免费页面字段/角色/多页验收是独立维度，B07、B08、H08等在真实字段或项目数据维度未完成终态验收时保持 🟡，不能以自动化测试替代真实验收。

> 最终结论：开发分支已落地一批可运行能力与诚实矩阵，但 **不能宣称 77 项全部通过或 V2.0 已验收**；Issue #1 仍应保持 OPEN，由用户审阅后决定后续范围。
