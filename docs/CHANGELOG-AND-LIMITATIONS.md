# 变更记录、已知限制与路线图（Changelog & Limitations）

| 文档编号 | 版本 | 更新日期 | 状态 | 权威层级 |
|---|---|---|---|---|
| `DOC-06` | `v0.4.2` | 2026-12-18 | 生效中 | L6 · 变更与透明披露 |

---

## 一、版本变更记录（Changelog）

### `v0.4.2`（2026-12-18 · RWBV-1.1-RECT-02 第二轮定向整改：统计脚注关联、撤稿 DOI 三态闭环、C1/C2/C3 财务引擎、统一跨文件引擎与数据错配/新闻边界）
- **整改包 A · 统计显著性与脚注/表注关联（`R07`, `A03`, `A-STAT-01..06`）**：
  - 升级 [`packages/core/src/office-formats.ts`](../packages/core/src/office-formats.ts) 解析 Word `.docx` 中的 `word/footnotes.xml` 与 `word/endnotes.xml`，并在正文保留内联角标与脚注映射。
  - 升级 [`packages/core/src/parser.ts`](../packages/core/src/parser.ts) 提取 Markdown 脚注（`[^n]:`）、表下注释（`注：` / `表注：`）、尾注与附录统计说明，同时阻止表格表头行误入统计断言句子流。
  - 新增 [`packages/core/src/statistical-checks.ts`](../packages/core/src/statistical-checks.ts)，按「已绑定披露 / 他组样本量或多重样本量歧义待确认 / 全文缺失」区分处理，消除表格脚注 `R07` 误报且保持 `A03` 零漏报。
- **整改包 B · 撤稿 DOI 端到端闭环与三态机（`A04`, `R06`, `B-DOI-01..07`）**：
  - 升级 [`packages/core/src/source-provenance.ts`](../packages/core/src/source-provenance.ts)：支持平衡括号提取含 `(...)` 的 `doi.org` 链接、全半角尾标清洗、DOI 去重归并与畸形 DOI 格式报错（`rule:doi-format-check`）。
  - 升级 [`packages/core/src/live-verifier.ts`](../packages/core/src/live-verifier.ts)：DOI/arXiv 优先排序进入核验配额；Crossref（放宽至 2MB）与 OpenAlex 改为**独立并发查询**（支持 `retract`/`withdraw`/`withdrawn`/`expression_of_concern`/`撤稿`/`撤回`）；强制落位 **State A（已发现撤稿）/ State B（未发现撤稿记录）/ State C（无法核实：超时、DNS/代理拦截、HTTP 错误、返回缺撤稿字段、双源冲突）**，失败时必发 `unknown` 批注且严禁删除覆盖率守卫或折叠为 `PASS`；离线模式下对含 DOI 文档强制保留未执行在线撤稿核验的边界护栏。
- **整改包 C · C1/C2/C3 确定性财务计算引擎（`F02`, `F04`, `R01`, `R02`, `C-FIN-01..09`）**：
  - 新增 [`packages/core/src/financial-forensics.ts`](../packages/core/src/financial-forensics.ts)，落地行名单位/序号清洗、金额数量级统一换算（`亿元`/`万元`/`千元`/`元`）与不兼容单位拒绝、解除 4 列限制、列序无关横向合计、跨句与多行列表聚合、`(营收 - 成本) / 营收` 毛利率推算与显式错误公式识别（如 `毛利 / 成本`）、表文毛利率对比、期间/税制/合并口径与舍入精度容差守卫、仅报结果缺计算依据诚实标注，并按 9 字段规范输出可复核计算证据。
- **整改包 D · 统一事实元组跨文件一致性引擎（`M01–M04`, `R03`, `D-CROSS-01..09`）**：
  - 新增 [`packages/core/src/cross-doc-engine.ts`](../packages/core/src/cross-doc-engine.ts)，统一抽取所有文件表格与正文中的 `(对象, 规范指标, 数值/日期/状态, 单位, 期间, 口径, 版本, 定义, 引用文件)` 事实元组，支持同义指标归并（`营收`↔`营业收入`），前置校验期间/税制/版本/事件日与披露日/同名不同定义等价条件，精准定位同口径数值矛盾、对象状态矛盾与显式跨文件引错值并输出 8 字段依据。
- **整改包 E · 表文数据错配与新闻表达边界（`AI04`, `R04`, `N02`, `N04`）**：
  - 新增 [`packages/core/src/data-mismatch.ts`](../packages/core/src/data-mismatch.ts)，在提供原始数据表的范围内诊断对象/行映射错误、年份/期间错绑、单位数量级错绑、相似指标错配与比较排序结论反转。
  - 优化 [`packages/core/src/genre.ts`](../packages/core/src/genre.ts) 与 [`packages/core/src/deterministic-engine.ts`](../packages/core/src/deterministic-engine.ts)：新闻体文档级仍保持严格核查（不豁免匿名转述、无源硬数据与“据说/有人认为”），但在句级保护纯文学比喻与具名官方机构/具名专家引述；顺带修复 [`packages/core/src/parser.ts`](../packages/core/src/parser.ts) 将 `.html` 网址误判为缺失本地文件的 Bug。
- **新增 32 项定向整改正反边界测试**：[`tests/rwbv11-rect02.test.ts`](../tests/rwbv11-rect02.test.ts) 完整覆盖 `A-STAT-01..06`、`B-DOI-01..07`、`C-FIN-01..09`、`D-CROSS-01..09`、`AI04` 与 `R04/N02`。

### `v0.4.1`（2026-12-17 · RWBV-1.1 诊断整改：Node 20 PDF 兼容、PASS 诚实化、财务公式验算与跨文件一致性）
- **P0 工程兼容与联网核验修复**：
  - 在 [`packages/cli/src/pdf-reader.ts`](../packages/cli/src/pdf-reader.ts) 中新增 ES2024 `Promise.withResolvers` / `URL.parse` 垫片，彻底修复 Node 20 环境下 `pdfjs-dist` 解析崩溃问题；并在 [`packages/cli/src/fs-loader.ts`](../packages/cli/src/fs-loader.ts) 中隔离多文件扫描时的单份解析异常，写入盲区声明而不中断其余文件核验。
  - 修复 [`packages/core/src/live-verifier.ts`](../packages/core/src/live-verifier.ts) 执行 `--verify-live` 后仍残留旧版盲区文案的问题；补齐 Crossref `updated-by` 撤稿字段解析，并新增 OpenAlex DOI `is_retracted` 二次交叉查验。
- **`PASS` 诚实化治理与文档用途防错配**：
  - 新增 [`detectDocumentPurpose`](../packages/core/src/genre.ts) 与 `rule:coverage-insufficiency-guard` / `rule:unsupported-domain-guard`：对零核实依据或仅附未核验出处的实质文档禁止静默输出 `PASS`，诚实保留为 `NEEDS_HUMAN`；识别法律争议/仲裁类文书时，明示不替代律师判断并停止对当事人日期/金额/法条的学术外链误报。
- **财务/列表算术、统计口径、修辞豁免与跨文件一致性升级**：
  - 新增 [`packages/core/src/forensic-checks.ts`](../packages/core/src/forensic-checks.ts)，补齐表格横向行合计、表内与正文利润减法公式（`营收 - 成本 = 利润`）、显式毛利率/净利率/增长率公式复算、列表与行内显式加总、文内金额基数一致性、证据目录编号与页码范围闭环，以及按匹配列头比对的通用跨文件表格/指标/完工状态冲突检测。
  - 修复 [`packages/core/src/deterministic-engine.ts`](../packages/core/src/deterministic-engine.ts) 中 `p < 0.01` 被误纳入方法论豁免列表的逻辑反置缺陷；精准收窄新闻/评论体修辞豁免防止模糊信源与极端断言逃逸；将学术/科研模板中泛化背书（“研究表明”）从 `blocker` 回调为 `high`（`NEEDS_HUMAN`），同步更新 `profiles/*.json`。
  - 新增最小开放格式示例夹具 [`examples/sample-office-formats/`](../examples/sample-office-formats/)（`.docx` + `.pdf`）及 9 组正反例回归测试 [`tests/rwbv11-rectification.test.ts`](../tests/rwbv11-rectification.test.ts)。

### `v0.4.0`（2026-12-17 · 安全治理地基 + 六大任务组合 + 单篇速审/项目审计 + 中学生可读默认界面 + 可选概率分流决策引擎）
- **阶段 C · 可选概率分流与确定性决策引擎（VeriMark Decision Engine）**：
  - **纯代码横向决策核**：新增 [`packages/core/src/decision-engine.ts`](../packages/core/src/decision-engine.ts)，落地风险 × 置信度 × 证据充分性三轴决策矩阵，严格保证确定性红线绝对支配、证据缺口不可豁免、分布外 `other` 防误放行与全闭区间 `[0, 1]` 合法性校验。
  - **可插拔 `gemini-decision-2` 适配器与 PDF Token 策略**：新增 [`packages/core/src/gemini-decision-adapter.ts`](../packages/core/src/gemini-decision-adapter.ts)，接入 `/v1beta/decisions`（`x-goog-api-key`、零输出 Token、分批重试与 429 退避、自动切换 PDF `PAGE_TEXT` 与 `PAGE_IMAGE + PAGE_TEXT`），并打通 CLI（`--decision` / `--decision-model` / `--decision-paid`）、服务端 `/api/decision-triage` 与 Web Studio 可选开关；详细架构见 [`docs/DECISION-ENGINE.md`](DECISION-ENGINE.md)。
  - **按需 L4 智能路由**：升级 [`packages/core/src/byok-client.ts`](../packages/core/src/byok-client.ts)，仅将高风险/低置信升级断言聚焦送审深度模型，零升级断言时跳过高成本生成调用。
  - **概率校准与选择性风险工具链**：新增 [`packages/core/src/calibration.ts`](../packages/core/src/calibration.ts)，支持 Brier Score、Log Loss、ECE、Reliability Diagram 分桶、Selective Risk/Coverage 曲线与跨模型版本重校准对比。
- **阶段 B · 产品收敛、六大任务组合与人话界面升级**：
  - **六大审查任务自由组合**：新增 [`packages/core/src/tasks.ts`](../packages/core/src/tasks.ts)，拆出「核对事实 / 核对数据 / 核对来源 / 检查前后一致 / 发现潜在风险 / 检查交付完整」6 项正交任务（CLI 支持 `--tasks`，Studio 顶部支持一键增减）；既有 7 套 Profile 降级为快捷场景预设，保持既有接口向后兼容。
  - **单篇速审（`quick_review`）与项目审计（`project_audit`）清晰边界**：单篇速审完整可用不残缺；导入多份关联文件时给出温和无损升级提示条，一键切换「项目审计」开启多文件对照、基准红线回扫与终审签核。
  - **多文件口径对照视图**：新增 [`packages/core/src/comparison.ts`](../packages/core/src/comparison.ts)，自动汇总跨文件共享表格指标、资产编号分裂与基准红线冲突，在项目审计模式中提供可点击跳转的对比表。
  - **审阅行动闭环清单**：在 [`packages/core/src/verdict.ts`](../packages/core/src/verdict.ts) 中新增 `accepted_risk` 裁决与 `computeActionProgress`，Studio 顶部展示实时处置进度条（待处理 / 人工已核实 / 已挂补丁 / 已接受风险）与一键筛选。
  - **中学生可读默认界面（Web Studio + Chrome MV3 扩展同步）**：默认界面去除 `L1–L4`、`S0–S4`、`SIFT`、`BYOK`、`原子断言` 等生僻缩写，证据卡围绕「哪里有问题 / 为什么值得注意 / 依据与来源状态 / 建议怎么处理」展开，所有专业代码与 PROV-O/W3C 锚点收纳在可折叠「查看技术核验明细」区中；「逐句核对概况」明确区分「已核实」与「仅附出处待核验」。
- **阶段 A · P0 网络/文件安全加固与证据状态统一**：
  - 新增统一安全模块 [`packages/core/src/security.ts`](../packages/core/src/security.ts) 与 Node DNS 解析适配器 [`packages/cli/src/net-security.ts`](../packages/cli/src/net-security.ts)。
  - 修复 `live-verifier.ts` 与 `server.ts` 使用 `redirect: 'follow'` 可能被公网 302 跳转至内网/云元数据地址绕过 SSRF 校验的漏洞；改为 `redirect: 'manual'` 逐跳重检（含 DNS A/AAAA 实解 IP 检查、IPv4 特殊进制/IPv6 内网拦截、最大跳数与流式响应体上限）。
  - 加固 `byok-client.ts`：Gemini API Key 改由 `x-goog-api-key` 请求头传输，校验自定义 `baseUrl`（仅 `ollama` 允许回环地址），并对错误响应执行密钥脱敏。
  - 加固 `office-formats.ts`：引入 `safeUnzipDocx` 限制压缩包大小、解压总字节数、条目数与路径穿越，防 ZIP 炸弹。
  - 新增显式 `SourceVerificationState`、轻量 PROV-O `VerificationRecord` 与 `C2paVerificationStage`；抽离唯一权威三态裁决函数至 [`packages/core/src/verdict.ts`](../packages/core/src/verdict.ts)；全量重新同步 7 套 `profiles/*.json` 并收敛 7 份权威文档。

### `v0.3.0`（2026-12-17）
- 上线 Master Proof-Sheet 红笔手稿界面、三套交互式 SVG 透视可视化（文档脉络热力带、信源金字塔、逐句分布条）。
- 落地 Crossref/OpenAlex 论文撤稿检测、表格构成占比偏离 100% 验算、IPTC `DigitalSourceType` 与 C2PA `caBX` 提取、SIFT 考据标签与 W3C `TextQuoteSelector`。

### `v0.2.0`（2026-12-17）
- 落地文体模态自动分流与文学修辞豁免、信源层级初评、公开库联网查证、原生 Word (`.docx`) / PDF 批注副本导出、Chrome MV3 网页批注插件与可复用 GitHub Action。

### `v0.1.0`（2026-12-17）
- 初始版本：确定性离线核验引擎、图片二进制元数据提取、BYOK 锚点校验、非破坏性外骨骼补丁协议与仓库自检。

---

## 二、公开已知限制清单（Honest Limitations）

以下能力边界为当前真实状态，绝不对外夸大或隐藏：

1. **尚未完成独立真实世界隐藏盲测**：当前自动化测试（91 项）覆盖单测、规则正反边界例、工作流组合与安全对抗，但尚未完成由独立测试方主持的原始 24 样本复测与 36 份隐藏样本盲测（须待阶段 4/5/6 独立裁决）。
2. **外部未提供原文的语义支撑与错配核验边界**：Crossref / OpenAlex / arXiv / HTTP 200 命中仅说明文献或网页存在（`source_exists`），不含对外部闭源或未附原文页面正文是否真正支持作者论断的离线语义判定；文内数据错配检测（`AI04`）仅在对照数据表或被引用文档已纳入本次审查材料时具备确定性定位能力。
3. **DOI 撤稿查验受公开库覆盖范围与网络环境限制**：仅覆盖 Crossref 与 OpenAlex 已登记的撤稿/撤回/关注声明记录，未接入付费 Retraction Watch 商业接口或知网（CNKI）等闭源中文数据库；在无网、超时、代理 Fake-IP 被 SSRF 防护拦截或返回缺字段时，系统严格保留为「无法核实（`NEEDS_HUMAN`）」而不放行。
4. **复杂财务会计准则与多层级合并抵消局限**：确定性财务引擎可核验显式加总、利润减法、毛利率/净利率/增长率及已知税制/合并/期间口径守卫，但不替代注册会计师审查递延所得税、公允价值变动、合并抵消分录或未披露调节项。
5. **非专业法律效力与医学临床裁决工具**：法律争议文书仅辅助查验金额/日期/证据清单闭环，绝不判断诉讼请求成立性、合同效力或判例现行有效性。
6. **C2PA 暂未执行密码学签名与可信 CA 根链验证**：当前仅提取 PNG `caBX` / JPEG `APP11` 容器及 XMP/IPTC 声明，存在伪造或剥离元数据可能。
7. **扫描版图片型 PDF 与复杂跨页合并单元格局限**：当前 `pdfjs-dist` 仅解析文本层 PDF，纯扫描图片页无法抽取正文；高度不规则的 PDF 视觉排版或跨页无表头合并单元格可能导致表格行列提取不完整。
8. **浏览器静态模式限制**：纯前端模式受浏览器 CORS 限制，无法直接发起跨站网页抓取与公开库探测，需配合本地 `verimark studio` 服务或 CLI 使用。
9. **未做像素级视觉语义审图**：图片检查目前聚焦二进制元数据与人工坐标针脚，不判定画面构图、服饰或人脸细节一致性。

---

## 三、后续路线图

- **V0.5（独立专项）**：**VeriMark 真实世界盲测计划**（阶段 4/5 独立复测通过后启动 36 份隐藏样本库、问题级 5 维度盲评与校准报告）。
- **V0.5+（探索深化）**：W3C PROV-O 完整溯源导出、C2PA 密码学验签集成、本地 WASM OCR 与跨文档证据依赖图谱。
