# 企业关联比对 Chrome 插件

![Chrome](https://img.shields.io/badge/Chrome-120%2B-4285F4?logo=google-chrome&logoColor=white) ![Manifest](https://img.shields.io/badge/Manifest-V3-4285F4?logo=googlechrome&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white) ![Tests](https://img.shields.io/badge/tests-187%20passing-brightgreen) ![Version](https://img.shields.io/badge/version-2.0.13-orange) ![License](https://img.shields.io/badge/license-TBD-lightgrey)

内部审计人员的 Chrome 浏览器扩展。手动在「风鸟 Riskbird」企业详情页或「中注协企业数据库」企业快照页采集多家单位的信息，自动比对法人、联系电话、邮箱、注册地址、主要人员和企业状态，输出风险等级、命中证据、可直接复制的审计结论，以及多表结构 Excel 底稿。

第一版不支持自动搜索企业，不绕过登录、验证码或访问限制；审计人员仍需手动打开风鸟页面。比对引擎、Excel 生成、历史记录仅在当前浏览器本地存储。

## V2.0 升级冻结计划（待开发）

**[风鸟免费网页版 V2.0 一次性升级冻结方案](docs/superpowers/specs/2026-12-29-riskbird-affiliation-v2-frozen.md)**：风鸟为主数据源，2026-12-30 补充条款允许用户正常登录且网页可见的中注协企业数据库内嵌同花顺快照作为可选补充源；覆盖 77 项规则/口径及 G0–G5 内部验收门，由本机 Agent 实测 DOM 适配和字段可用性后增量开发，统一验收 V2.0。当前为 V2.0.13 候选版本，待审阅与最终验收，本计划不代表全部验收已完成。

## 主要能力

- 采集当前页企业：企业名称、登记状态、成立日期、注销/吊销/迁出/经营异常时间、法定代表人、注册地址、联系电话列表（含"更多"展开后的号码）、邮箱、主要人员、历史变更（仅保留人员类与住所类；人员类用于同期任职比对，校正弹窗只读查看）、来源 URL、采集时间
- 可选补充源：用户主动打开已正常登录的中注协企业数据库企业快照页即可采集；同一企业分别保留风鸟与中注协原始快照，以统一社会信用代码合并比对；当前联系方式不会冒充历史联系方式，跨源同一事实仅计分一次，字段冲突提示人工核实。
- 分页采集与覆盖状态：基本信息、上市信息企业高管、经营信息等核心列表按模块真实分页逐页采集并恢复原页，记录页面显示总数、已采条数、总页数与已访问页数、时间范围；骨架屏超时、权限限制、未访问、真实零条、部分采集分别记录并在界面/Excel提示，不把未取得写成空
- 比对规则：法人/电话全等/邮箱全等/人员交叉/历史同期任职（确定重叠）为强命中；电话尾号/企业自有邮箱域名/地址 token 共现/历史任职待核实为疑似命中（QQ、163、Gmail 等公共邮箱域不参与域名命中）；注销、吊销、撤销、迁出、经营异常为高关注项
- 历史同期任职：从「变更信息」还原每人在法定代表人、财务负责人、主要人员岗位上的任职区间；同一人两家企业区间确定重叠提示「历史同期任职」，任一侧起始日期未公示仅可能重叠提示「历史任职待核实」；以公示变更日期为界，历史「主要人员」不区分董事/监事/经理具体职务
- 股东/高管人员清单：明细页新增可筛选的“股东、高管及其他人员清单”，列示法人、股东、主要人员、实际控制人、受益所有人/股东、合伙人、分支负责人及历史人员，标注持股比例、当前/历史、来源和“跨企业同名/同主体”以便和纸质询价单核对；Excel 同步增加“人员与股东清单”工作表。
- 风险等级：高/中/低/无；按独立企业对分别评估后取最高等级，同一姓名多角色、同一联系方式多来源及同一有向持股边去重，当前/历史/跨字段地址按规范化地址事实去重；弱字段/公共服务线索不自动升级，派生辅助线索只提示不单独计分；企业状态高关注单独提示，不参与关联风险升级
- 复制结论：可直接粘贴到审计底稿
- 导出 Excel：包含"比对结论""证据明细""原始采集数据"三张工作表
- 历史记录：本地保存最近 20 次比对结果（FIFO 截断），可重新打开

## 目录

- [主要能力](#主要能力)
- [环境与依赖](#环境与依赖)
- [安装](#安装)
- [开发命令](#开发命令)
- [开发提示](#开发提示)
- [加载未打包扩展](#加载未打包扩展)
- [使用流程](#使用流程)
- [字段缺失与校正](#字段缺失与校正)
- [软上限与历史记录](#软上限与历史记录)
- [技术架构](#技术架构)
- [项目结构](#项目结构)
- [隐私与数据](#隐私与数据)
- [已知限制](#已知限制)
- [路线图](#路线图)
- [贡献](#贡献)

## 环境与依赖

- Node.js 18 及以上
- npm 9 及以上
- Chrome 120 及以上（启用 Manifest V3 侧边栏）

## 安装

```bash
npm install
```

## 开发命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 持续监听构建到 `dist/` |
| `npm run build` | 一次性生产构建 |
| `npm test` | 运行 Vitest 单元测试（187 个用例）|
| `npm run typecheck` | TypeScript 严格类型检查 |

## 开发提示

- `npm run dev` 持续监听构建到 `dist/`；源码修改后到 `chrome://extensions/` 点击扩展卡片的「重新加载」即可看到效果。
- `npm run test:watch` 进入 Vitest 持续模式；调试单个模块可使用 `npm test -- normalize`、`npm test -- comparator` 等。
- 提交前请确保 `npm run typecheck` 通过——项目使用 `tsc --noEmit` 严格模式。
- 风鸟页面 DOM 结构变化时，只需调整 `src/content/riskbirdSelectors.ts` 与 `riskbirdExtractor.ts`，比对引擎与导出逻辑应保持稳定。
- 完整设计规范见 [`docs/superpowers/specs/`](docs/superpowers/specs/)，手工测试清单见 [`docs/manual-test-checklist.md`](docs/manual-test-checklist.md)。

## 加载未打包扩展

1. 执行 `npm run build`，确认 `dist/` 已生成。
2. 打开 Chrome，访问 `chrome://extensions/`。
3. 右上角打开「开发者模式」。
4. 点击「加载已解压的扩展程序」，选择项目根目录下的 `dist/` 文件夹。
5. 扩展加载后，工具栏会出现「企业关联比对」图标；首次点击会打开侧边栏并记忆行为。

> Manifest V3 中 `sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` 已在 `background.ts` 中注册。仍可在 `chrome://extensions/` 的扩展详情中手动打开「侧边栏」。

## 使用流程

1. 打开 Chrome，登录风鸟 Riskbird 并进入任一企业详情页（URL 含 `/ent/`）。
2. 点击工具栏的「企业关联比对」图标，打开侧边栏。
3. 点击「采集当前企业」按钮；侧边栏会写入企业名称、状态、法人、地址、电话列表、邮箱、主要人员、来源 URL、采集时间。电话存在"更多"展开时，采集器会尝试同时获取已展开的号码。
4. 切换到第二家、第三家企业详情页，重复采集。常用比对数量为 3 家，采集 3 家后会出现"已达到常用比对数量"提示。
5. 继续添加企业。超过 10 家时会显示"建议分批核查"提示，但仍允许继续生成结果。
6. 点击「生成结果」侧边栏会显示风险等级、结论摘要和关键证据表。
7. 可点击「打开明细页」查看完整证据表、原始采集数据、来源 URL；可点击「复制结论」粘贴到审计底稿；可点击「导出 Excel」下载 `.xlsx` 底稿。
8. 历史记录区显示最近 20 条历史，每条记录都可重新打开明细页。

## 字段缺失与校正

- 字段不可见、需登录或页面未展示时，采集器记录为"未展示/字段缺失"。
- 电话"更多"展开失败时，提示"电话更多未展开"。
- 单个企业卡片支持「校正」按钮，可手动修正企业名称、状态、法人、地址、电话、邮箱；校正弹窗同时只读列出采集到的人员类、住所类历史变更，并标出其中参与人员比对的人员任职变更。

## 软上限与历史记录

- 已采集企业超过 10 家时，侧边栏顶部提示"已采集企业较多，建议分批比对以便复核；当前仍可继续生成结果。"，同时在比对结果 warnings 中记录"已采集企业较多，建议分批比对以便复核"。
- 采集满 2 家后自动生成比对并写入历史；手动点击「生成结果」刷新时，同一批企业就地更新该条记录。
- 历史记录仅保留最近 20 条；写入第 21 条时自动删除最早一条。
- 历史记录按生成时间倒序展示；标题默认显示前 3 家企业全称，企业超过 3 家或名称过长时改用简称，超过 3 家追加"等 N 家"。
- 历史记录可重新打开明细页、复制结论、导出 Excel。

## 技术架构

插件按职责划分为四个扩展面与若干共享模块。

### 四个扩展面

| 扩展面 | 入口 | 职责 |
| --- | --- | --- |
| Content Script | `src/content/content.ts` | 在风鸟企业详情页读取 DOM，提取企业字段；不做关联判断 |
| Background Service Worker | `src/background/background.ts` | Content Script 与 UI 之间的消息路由；当前采集、当前结果、最近 20 条历史记录的唯一可信来源 |
| Side Panel | `src/sidepanel/sidepanel.ts` | 审计人员工作台：已采集列表、结果摘要、关键证据（最多 8 条）、历史记录（最多 20 条）、复制/导出/明细页入口 |
| Detail Page | `src/detail/detail.ts` | 独立标签页：完整证据表、原始采集数据、来源 URL、采集时间；按 `?recordId=` 从 Background 读取历史 |

### 共享模块（`src/shared/`）

- `types.ts` — `CompanyCapture` / `EvidenceItem` / `ComparisonResult` / `HistoryRecord` 与消息类型
- `normalize.ts` — 姓名/电话/邮箱/地址/公司简称的纯函数标准化
- `comparator.ts` — 两两配对的关联比对引擎
- `roleTimeline.ts` — 从当前任职与历史变更重建每人的角色任职区间
- `conclusion.ts` — 风险等级判定 + 复制结论文本生成
- `excel.ts` — `xlsx` 三表底稿构造

### 关键设计约束

- **Background 是唯一可信状态**。Side Panel 和 Detail Page 仅渲染 Background 与 `chrome.storage.local` 提供的数据，不维护独立状态副本。
- **采集器与比对引擎解耦**。风鸟 DOM 变化时只调整 `src/content/`，`src/shared/` 与 `src/background/` 不动。
- **直接 `chrome.storage.local` 调用集中在 `src/background/storage.ts`**，避免历史记录 FIFO、迁移、容错逻辑分散。
- **统一社会信用代码不作为关联依据**，因为它通常代表同一主体。
- **结论采用审计排查口径**（"疑似存在关联关系"），不作法律认定。

## 项目结构

```
public/manifest.json        # MV3 清单
src/
  shared/                   # 类型、标准化、比对引擎、结论生成、Excel 导出
  background/               # 后台服务、存储、历史、会话、消息路由
  content/                  # 风鸟页面采集器
  sidepanel/                # 侧边栏 UI
  detail/                   # 明细页 UI（在新标签中打开）
tests/                      # Vitest 单元测试与 JSDOM 采集器 fixture
docs/                       # 设计规范、计划、手工测试清单
dist/                       # 构建产物（加载扩展时使用）
```

## 隐私与数据

- 全部数据仅保存在当前 Chrome 浏览器的 `chrome.storage.local` 中。
- 插件不向任何外部服务器发送数据；不上传、不同步、不出网。
- 卸载扩展时，`chrome.storage.local` 中的数据会被 Chrome 一并清理。

## 已知限制

- 仅支持风鸟 Riskbird 企业详情页（`https://www.riskbird.com/ent/*`）。
- 不绕过登录、验证码或访问限制；未登录或风鸟未开放接口时，部分字段可能采集不到。
- 第一版不支持天眼查、企查查等其它来源。
- 不使用统一社会信用代码作为关联依据，因为它通常代表同一主体。
- 比对结果采用审计排查口径（"疑似存在关联关系"），不作法律认定。

## 路线图

第一版明确不交付、可能在后续版本考虑的能力：

- [ ] 天眼查 / 企查查等其它企业信源采集器
- [ ] 自动搜索企业并跳转详情页
- [ ] 历史记录云同步与跨设备复用
- [ ] 在结论中纳入统一社会信用代码之外的更强身份关联（如股权穿透）
- [ ] Chrome Web Store 发布
- [ ] CI 工作流（GitHub Actions）自动跑 `npm test` + `npm run typecheck`
- [ ] 国际化（i18n）支持

## 贡献

- 修改风鸟采集器时，优先在 `tests/fixtures/` 准备 JSDOM fixture，并在 `tests/content/riskbirdExtractor.test.ts` 中增加对应用例。
- 修改比对规则时，请同步更新 `tests/shared/comparator.test.ts` 与 `tests/shared/conclusion.test.ts`。
- 修改存储与历史记录时，注意 FIFO 20 条上限与同一比对范围的就地更新逻辑。
- 完整手工测试清单见 [`docs/manual-test-checklist.md`](docs/manual-test-checklist.md)。

## V2.0 升级开发分支（待审阅）

- 冻结方案：`docs/superpowers/specs/2026-12-29-riskbird-affiliation-v2-frozen.md`
- 可行性矩阵：`docs/verification/riskbird-field-matrix.md`
- 77 项规则覆盖矩阵：`docs/verification/rule-coverage-matrix.md`
- 真实浏览器验收记录：`docs/verification/real-browser-acceptance.md`
- 开发与测试报告：`docs/V2.0-development-report.md`
- 变更日志：`CHANGELOG.md`

当前分支为 `feat/riskbird-affiliation-v2`。V2 候选项已在原三表基础上新增「企业对评分」「规则与覆盖」工作表、证据规则元数据、审计项目/批次与本地 JSON 导入导出、关系图谱、地址层级与股权/控制/公共事件规则；部分冻结规则仍为 PARTIAL/未实现，详见覆盖矩阵，须经用户最终验收后才可发布 V2.0，不得将本分支存在视为全部验收通过。
