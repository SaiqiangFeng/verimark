# VeriMark

> **让每一份重要材料，都经得起认真审阅。**
> **VeriMark v0.4.2** 是一款面向 AI 时代高密度材料的**非破坏性审校红笔手稿（Proof-Sheet）与验真外骨骼**——不修改原件，即可为文章、学生作业、科研资料、管理汇报、网页、Word (`.docx`)、PDF、图片及多文件项目包叠加清晰的核验批注、来源可靠度分布、跨文件对照表、审阅行动清单与安全改写建议。

---

## 为什么需要 VeriMark？

当每一份作业、研报、汇报、提案和网页文章都可能混杂 AI 生成与二手转述时，真正稀缺的不是“产出速度”，而是**审阅者的注意力与可复核的依据**：

- **黑盒“AI 检测器”**：只给出一个无法复核的“AI 率 XX%”玄学数字，误伤严肃写作者，也回答不了“究竟哪一句失实、哪条参考文献是编造的”。
- **返工式批改**：发现问题只能打回重写，高成本且容易破坏原稿上下文。

**VeriMark 的解法：先让人看懂，再让人信服——把“发现问题 → 找到依据 → 完成审阅”外置为可追溯、不篡改原件的审校外骨骼。**

| 维度 | 传统 AI 检测 / 人工通读 | VeriMark v0.4.2 审校方案 |
|---|---|---|
| **结论诚实度** | 伪精确 0–100 分或玄学 AI% | 严格三态结论（**通过** `PASS` / **建议复核** `NEEDS_HUMAN` / **严重问题** `FAIL`），零核实依据、外部 DOI 核验失败或领域不适配时绝不静默签发 `PASS`，明确区分「已发现撤稿 / 未发现撤稿 / 无法核实」与「已核实 / 仅附出处待核验」 |
| **双工作流边界** | 单篇与复杂工程混为一谈 | **单篇速审（`quick_review`）** 独立完整不残缺；**项目审计（`project_audit`）** 聚焦统一事实元组（对象-指标-期间-口径-版本-状态）跨文件比对、等价门控防误报、基准红线回扫与真人签核 |
| **按任务自由组合** | 固定模板难以覆盖交叉需求 | **6 项正交审查任务**自由开关（核对事实 / 核对数据 / 核对来源 / 检查前后一致 / 发现潜在风险 / 检查交付完整），7 套场景作为快捷预设保留兼容 |
| **中学生可读界面** | 满屏内部缩写与工程术语 | 默认界面全程自然中文，每条卡片直答四个核心问题（哪里有问题 / 为什么值得注意 / 依据与来源状态 / 建议怎么处理）；专业代号与审计字段收纳于「查看技术核验明细」折叠区 |
| **审阅闭环与交付** | 看完告警无处落地 | 内置**审阅行动清单**（待处理 / 人工已核实 / 已挂补丁 / 已接受风险），原件零改动一键另存 **Word 原生批注（`.docx`）**、**PDF 原生便签（`.pdf`）**、眉批 Markdown、离线 HTML 与开放账本 |

---

## 诚实能力边界（哪些可信赖，哪些明确不做）

基于公开测试与已知限制复核（详见 [docs/CHANGELOG-AND-LIMITATIONS.md](docs/CHANGELOG-AND-LIMITATIONS.md)），VeriMark 坚持透明划界：

- **可信赖的确定性初筛**：参考文献 `[n]` 闭环、畸形 DOI 检测、Crossref 与 OpenAlex 独立双源并发撤稿与 404 核查（严格三态机：失败/超时/字段缺失/双源冲突均保留 `NEEDS_HUMAN` 不降级 `PASS`）、`.docx`/Markdown 脚注与表注统计样本量关联校验、表格纵横合计（顺序无关与单位换算）与占比偏离 100%、利润与毛利率/净利率/增长率公式复算（支持跨句、列表与显式错误公式识别）、文内表↔文数据错配（对象/年份/单位/相似指标/排序结论反转）、统一事实元组跨文件数值/状态/引用冲突检测（含期间/税制/版本/定义等价门控），以及图片二进制元数据声明提取。
- **须人工或可选模型复核**：泛化背书（“研究表明”）、匿名消息源转述（“据知情人士透露”“据说”）、真实来源正文是否真正支持作者观点（`source_exists` ≠ `source_supports`）、跨文件同名不同定义/口径差异、写作套话信号与复杂语义论证偏差。
- **明确不在当前能力范围内（绝不冒充可查）**：外部未提供原文网页/文献的离线语义支撑核验、下载期刊补充材料 Excel 查公式残留、学术图像查重、知网（CNKI）等闭源中文数据库检索、离线无 DOI 假判例真伪裁决、法律请求成立性与合同/医保条款效力审查、C2PA CA 证书链密码学验签及扫描版图片 PDF 的 OCR。

---

## 融合的领域前沿方法与工程安全标准

VeriMark 在轻量化架构内扎实落地多项事实核查、数字溯源与工程安全标准（完整规范见 [docs/README.md](docs/README.md)、[docs/EVIDENCE-AND-RULES.md](docs/EVIDENCE-AND-RULES.md) 与 [docs/ARCHITECTURE-AND-SECURITY.md](docs/ARCHITECTURE-AND-SECURITY.md)）：

1. **学术撤稿与真伪文献联网查证（Crossref / OpenAlex / arXiv）**：免费免配置直连公开学术库，揪出 AI 编造的假 DOI 与悬空引文 `[n]`，联合解析 Crossref `updated-by` / `update-to` / `is-retracted-by` 与 OpenAlex `is_retracted` 撤稿标记，并严格区分「仅附出处待核验（`cited_unverified`）」「来源存在（`source_exists`）」与「已核实支持（`source_supports`）」。
2. **逐句核对拆解与报表法务级验算**：按句粒度拆解文档的可核查陈述（已核实 / 仅附出处待核验 / 缺出处待核 / 存在冲突 / 修辞豁免），并自动对表格纵横合计、**构成占比之和偏离 100%**、利润减法公式、比率公式与列表加总执行确定性硬核验。
3. **三步查证线索（SIFT 框架）**：每条待核批注均生成结构化「三步查证线索」（1. 查来源背景 / 2. 找独立报道 / 3. 追原始出处），帮助审阅者直达一手原典而非困在二手转述回声室。
4. **IPTC `DigitalSourceType` 与 C2PA JUMBF 二进制元数据提取**：解析 PNG `caBX` / `tEXt` / `iTXt`、JPEG EXIF 与 XMP 元数据，识别 AI 生图参数与相机 EXIF，并显式标明核验深度（当前仅提取元数据/容器声明，未执行 CA 密码学验签）。
5. **W3C Web Annotation 锚点与 P0 工程安全防护**：采用标准 `TextQuoteSelector` + 轻量 PROV-O 核验记录；联网抓取与查证全程启用手动逐跳防 SSRF 重定向校验、DNS 实解 IPv4/IPv6 内网拦截、流式响应体上限熔断、自带模型密钥脱敏与 `.docx` 防压缩炸弹保护。

---

## 快捷场景预设与六大审查任务

既可以直接勾选 6 项审查任务（`fact_check` / `data_check` / `source_check` / `consistency_check` / `risk_review` / `delivery_review`），也可以使用 7 套快捷场景预设（[profiles/](profiles/)）一键带出推荐组合（涵盖高频刚需场景：学生交作业前自检、中层管理者周报/立项核查、内容编辑初审，以及教授/科研员/项目审计场景）：

| 审阅场景 | 快捷预设（[profiles/](profiles/)） | 核心抓手与审校输出 |
|---|---|---|
| **学生自检 / 教授审作业** | `academic-homework` | 引文编号闭环 + Crossref/OpenAlex 撤稿与假 DOI 查证 + 统计 `p` 值缺样本量提醒 + **自主思考锚点 vs 套话信号对照** + 答辩/口试追问 |
| **周报审核 / 高管审汇报** | `executive-report` | 表格纵横加总、占比之和、利润/比率公式与列表加总硬验算（见 [q4-exec-briefing.md](examples/sample-executive-deck/q4-exec-briefing.md)）+ 缺分母高增长陷阱 + 计划冒充完成 + 会上 Top 3 追问 |
| **科研资料查证** | `research-dossier` | **来源可靠度分布**（一手原典 vs 匿名转述回声预警）+ 样本量/时间窗/对照组缺项核查 + 三步查证线索 |
| **编辑审稿与项目审计** | `article-essay` / `aigc-creative` / `software-delivery` | 精准区分纯文学比喻与新闻无源事实 + Chrome 网页原地批注 + 跨文件表格/指标/完工状态对照 + 图片元数据检查与规格对齐 |

---

## 快速开始

需要 Node.js >= 20（含 Node 20 LTS 与 Node 22 LTS）。

```bash
npm install
npm run build
npm test
```

### 1. 启动交互式审校工作台（单篇速审 / 项目审计）

```bash
node packages/cli/dist/index.js studio --port 4173
```

工作台默认呈现 **六大审查任务栏**、**文档风险地图 + 来源可靠度分布 + 审阅行动清单** 与 **红笔审校双栏手稿**；支持直接拖入 `.docx` / `.pdf` / `.md` / `.csv` / 图片、一键 **联网查证来源**、导入多文件后温和切换 **项目审计（多文件对照）**，并一键另存带 **Word / PDF 原生批注** 的副本。

### 2. CLI 命令行审查、自由任务组合与另存原生批注版

```bash
# 单篇速审学生作业（默认离线秒出初审与口试追问）
node packages/cli/dist/index.js inspect examples/sample-student-homework/student-essay.md

# 按任务自由组合规则（仅核对数据 + 发现潜在风险）
node packages/cli/dist/index.js inspect examples/sample-executive-deck/q4-exec-briefing.md --tasks data_check,risk_review

# 开启免费公开库联网查证（Crossref/OpenAlex 撤稿检测 + arXiv + URL 存活）
node packages/cli/dist/index.js inspect examples/sample-student-homework/student-essay.md --verify-live

# 审查仓库自带的开放 Word (.docx) 或 PDF (.pdf) 示例并另存带原生批注的副本（原件零改动）
node packages/cli/dist/index.js inspect examples/sample-office-formats/q4-demo-brief.docx --profile executive-report --export-annotated
node packages/cli/dist/index.js inspect examples/sample-office-formats/paper-demo-snippet.pdf --profile academic-homework --export-annotated

# 项目审计模式：多文档口径对照 + 基准红线回扫 + 图片元数据检查
node packages/cli/dist/index.js inspect examples/sample-aigc --mode full --profile aigc-creative --out /tmp/demo-full

# 挂载非破坏性外骨骼补丁
node packages/cli/dist/index.js patch add --dir /tmp/demo-full --type risk --summary "占位图待重绘" --content "终版渲染前须去除违规道具。" --confirm

# 对当前仓库执行自身交付自检（对照权威追踪表与历史归档规格）
node packages/cli/dist/index.js self-check
```

### 3. 可选自带大模型（BYOK）与概率分流决策引擎（Decision Engine）

VeriMark 严禁将任何 API Key 写入账本或仓库，不配置任何密钥即可完整使用离线核验与免费公开库查证。如需进一步开启可选概率分流（零输出 Token 筛选高风险断言，确定性红线与证据缺口仍由本地代码兜底，架构详见 [docs/DECISION-ENGINE.md](docs/DECISION-ENGINE.md)）或大模型深度语义复核，可通过环境变量临时传入：

```bash
# 可选概率分流（默认 gemini-decision-2，读 GEMINI_API_KEY；付费层级可加 --decision-paid）
GEMINI_API_KEY=your_key_here \
node packages/cli/dist/index.js inspect examples/sample-executive-deck/q4-exec-briefing.md --decision

# 可选自带大模型（BYOK）深度语义交叉审查（支持 OpenAI 兼容 / Gemini / Anthropic / Ollama）
VERIMARK_PROVIDER=openai-compatible \
VERIMARK_MODEL=gpt-4o-mini \
VERIMARK_API_KEY=your_key_here \
node packages/cli/dist/index.js inspect examples/sample-executive-deck/q4-exec-briefing.md --byok
```

所有深度生成模型输出均经过**原文子串锚点防幻觉校验**，在原稿中找不到定位的质疑会被自动丢弃；概率分流输出受纯代码三轴决策核约束，绝不直接覆盖确定性红线。

### 4. Chrome Manifest V3 网页原地审校插件

执行 `npm run build` 后，在 Chrome 打开 `chrome://extensions/` → 开启开发者模式 →「加载已解压的扩展程序」→ 选择 `packages/extension/dist/`。可在任意网页原地浮现 Shadow DOM 审校手记与微型风险地图，支持切换文学修辞保护与**一键另存离线批注版 `.html`**。

### 5. GitHub Action 自动外骨骼巡检

内置可复用 Composite Action（[action.yml](action.yml)）与自动巡检工作流（[.github/workflows/verimark-audit.yml](.github/workflows/verimark-audit.yml)），可在任意仓库接入 PR 审校：

```yaml
- name: Run VeriMark Exoskeleton Audit
  uses: SaiqiangFeng/verimark@main
  with:
    target: docs/
    mode: full
    profile: auto
    verify-live: 'false'
    export-annotated: 'true'
```

---

## 仓库结构与权威文档

```text
verimark/
├── packages/
│   ├── core/          # 纯 TS 内核（安全防护、六大任务组合、跨文档对照、决策引擎与校准、单一裁决、DOCX/PDF 批注）
│   ├── cli/           # CLI 工具（inspect / studio / patch / self-check）、Node DNS 安全校验、PDF 解析与本地 Studio 服务
│   ├── web/           # Master Proof-Sheet 审校工作台（单篇速审/项目审计、行动闭环清单、多文件对照与 SVG 可视化）
│   └── extension/     # Chrome Manifest V3 网页原地审校浮层插件
├── profiles/          # 7 套与源码全量同步的快捷场景预设 JSON
├── examples/          # 开放演示样本（4 大单篇审阅场景 + AIGC 多文档项目审计样本）
├── docs/              # 权威文档体系（索引见 docs/README.md）
│   ├── README.md                    # 文档总目录与权威顺位
│   ├── CHARTER-AND-PRD.md           # 产品总纲、单篇速审/项目审计边界与六大任务组合架构
│   ├── EVIDENCE-AND-RULES.md        # 证据与来源核验状态标准、三态裁决定义与 C2PA 分级标准
│   ├── ARCHITECTURE-AND-SECURITY.md # 系统架构、W3C/PROV-O 数据模型与 P0 安全机制
│   ├── DESIGN-AND-VIZ.md            # Master Proof-Sheet 视觉规范、五套可视化与人话转译表
│   ├── TRACEABILITY-AND-TESTS.md    # 需求→实现→测试追踪表与回归质量门禁
│   ├── CHANGELOG-AND-LIMITATIONS.md # 版本变更记录、公开已知限制与 V0.5 盲测路线图
│   ├── DECISION-ENGINE.md           # 可选概率分流、gemini-decision-2 适配器与概率校准架构附录
│   └── archive/                     # 历史版本规格归档（SPEC-v0.1 ~ SPEC-v0.3）
├── action.yml         # 可复用 GitHub Action 自动外骨骼巡检
├── .github/workflows/ # CI 测试、自身交付自检与 PR 审校评论
├── tests/             # Vitest 核心功能、安全对抗、工作流与决策引擎回归套件
└── .verimark/         # 本工具对自己仓库跑出的自身交付自检外骨骼包
```

---

## 本仓库自身交付自检（Dogfooding）

根目录 [.verimark/](.verimark/) 由 `verimark self-check` 实时运行生成，以 [docs/TRACEABILITY-AND-TESTS.md](docs/TRACEABILITY-AND-TESTS.md)、[docs/EVIDENCE-AND-RULES.md](docs/EVIDENCE-AND-RULES.md) 及历史归档 [docs/archive/SPEC-v0.1.md](docs/archive/SPEC-v0.1.md)、[docs/archive/SPEC-v0.2.md](docs/archive/SPEC-v0.2.md)、[docs/archive/SPEC-v0.3.md](docs/archive/SPEC-v0.3.md) 为基准，反向核验 README 命令与代码实现映射（注：`self-check` 仅检验仓库内部一致性，不替代后续 V0.5 真实世界盲测；公开已知限制见 [docs/CHANGELOG-AND-LIMITATIONS.md](docs/CHANGELOG-AND-LIMITATIONS.md)）：

- [.verimark/audit-report.md](.verimark/audit-report.md)
- [.verimark/effective-overrides.md](.verimark/effective-overrides.md)
- [.verimark/human-signoff.md](.verimark/human-signoff.md)
- [.verimark/report.html](.verimark/report.html)

---

## License

MIT
