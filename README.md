# VeriMark

> **AI 让内容生成趋近免费，但验真成本与注意力防线正在失控。**
> **VeriMark** 是一个面向 AI 时代高密度交付物的**非破坏性审校红笔手稿（Proof-Sheet）与验真外骨骼**——无需修改原件，即可为文章、学生作业、科研资料、管理呈报、网页、Word (`.docx`)、PDF 与图片叠加可溯源的红笔眉批、可视化脉络透视、撤稿/引文实查与安全改写建议。

---

## 为什么需要 VeriMark？

当每一份作业、研报、汇报、提案和推文都可能混杂 AI 生成与二次转述时，真正稀缺的早已不是“产出速度”，而是**审阅者的注意力与信息辨伪能力**。现有方案往往陷入两个极端：

- **黑盒“AI 检测器”**：吐出一个无法复核的“AI 率 XX%”玄学数字，误伤严肃写作者，也无法回答“到底哪句失实、哪条引文是编造的”。
- **返工式批改**：发现问题只能反复打回重写，高成本且容易破坏原稿语境。

**VeriMark 的解法：把“审校、溯源与补丁”外置为可挂载、可追溯、非破坏性的认知外骨骼。**

| 维度 | 传统 AI 检测 / 人工通读 | VeriMark 外骨骼审校方案 |
|---|---|---|
| **裁决诚实度** | 伪精确 0–100 分或玄学 AI% | 严格三态印章（`PASS` / `NEEDS_HUMAN` / `FAIL`）+ 原子断言落地拆解，绝不虚构分数 |
| **验证深度** | 仅靠模型主观“猜” | **四层递进引擎**：L1 确定性算术/引文/占比硬核验 → L2 免费公开库实查（含撤稿检测）→ L3 透明思考锚点信号 → L4 可选 BYOK 锚点语义审查 |
| **视觉交互** | 密密麻麻纯文本批注 | **大师审校红笔手稿（Master Proof-Sheet）** + **三套无水分 SVG 透视图**（文档脉络热力带、S0–S4 信源金字塔、原子断言分布条） |
| **表达尊重** | 一刀切误杀修辞与创作 | **文体模态自动分流**：文学散文与观点评论自动豁免比喻、抒情与心理描写，仅对可证伪硬事实施加核验 |
| **交付形态** | 破坏原排版或停留在网页里 | 原件零改动，一键另存带 **Word 原生批注（`.docx`）**、**PDF 原生便签（`.pdf`）**、眉批 Markdown、离线 HTML 与 `.verimark/` 外骨骼账本 |

---

## 融合的领域前沿方法与安全治理标准

VeriMark 不是提示词套壳，而是在轻量化架构内扎实落地多项事实核查、数字溯源与工程安全标准（完整规范见 [docs/README.md](docs/README.md)、[docs/EVIDENCE-AND-RULES.md](docs/EVIDENCE-AND-RULES.md) 与 [docs/ARCHITECTURE-AND-SECURITY.md](docs/ARCHITECTURE-AND-SECURITY.md)）：

1. **学术撤稿与真伪文献实时实查（Crossref / OpenAlex / arXiv）**：零 API Key 直连公开学术库，不仅揪出 AI 编造的假 DOI 与悬空引文 `[n]`，更主动解析 Crossref `update-to` / `is-retracted-by` 与 OpenAlex `is_retracted` 标记，对**已撤稿论文**直接抛出 `S4` 阻断级警报；同时严格区分「已附出处待核验（`cited_unverified`）」「来源存在（`source_exists`）」与「来源支持原文（`source_supports`）」。
2. **FActScore 启发式原子断言拆解与表格法务级验算**：按句粒度拆解文档的可核查断言（已核实 / 已附出处待核验 / 缺出处待核 / 冲突高危 / 修辞豁免），并自动对表格合计行加总误差与**构成占比之和偏离 100%** 进行确定性硬核验。
3. **SIFT 四步事实核查框架**：每条离线/在线考据建议均结构化标注 SIFT 核查路径（`I · 查背景` / `F · 找佐证` / `T · 溯原典`），引导审阅者直达一手来源而非困在转述回声室。
4. **IPTC `DigitalSourceType` 与 C2PA JUMBF 二进制元数据提取**：直接解析 PNG `caBX` / `tEXt` / `iTXt`、JPEG EXIF 与 XMP 元数据，识别 `trainedAlgorithmicMedia`、`digitalCapture`、`c2pa` `claim_generator` 与生成 Prompt，并显式标明核验深度（当前仅做容器与元数据声明提取，未执行 CA 密码学验签）。
5. **W3C Web Annotation 锚点与 P0 工程安全防护**：采用标准 `TextQuoteSelector` + 轻量 PROV-O 核验记录；联网抓取与核验全程启用手动逐跳防 SSRF 重定向校验、DNS 实解 IPv4/IPv6 内网拦截、流式响应体大小熔断、BYOK 密钥脱敏与 `.docx` 防压缩炸弹保护。

---

## 四类高频真实场景

| 审阅角色 | 对应模板（[profiles/](profiles/)） | 核心抓手与审校透视输出 |
|---|---|---|
| **教授审学生作业** | `academic-homework` | 引文闭环核查 + Crossref/OpenAlex 撤稿与假 DOI 实查 + **自主思考锚点 vs 模板套话信号对照** + 口试追问提纲 |
| **高管审季度呈报** | `executive-report` | 表格分项加总与占比之和硬验算 + 缺分母高增长陷阱（见 [q4-exec-briefing.md](examples/sample-executive-deck/q4-exec-briefing.md)）+ 计划冒充完成 + 会上 Top 3 追问 |
| **科研员反回声室** | `research-dossier` | **S0–S4 信源成色金字塔**（一手原典 vs 匿名转述回声预警）+ 样本量/时间窗/对照组缺项核验 + SIFT 溯源检索包 |
| **深度读者与创作者** | `article-essay` / `aigc-creative` / `software-delivery` | 文学修辞自动豁免 + Chrome 网页原地红笔眉批 + Tier 0 基准红线跨文档回扫 + 图片取证与规格对齐 |

---

## 快速开始

需要 Node.js >= 20。

```bash
npm install
npm run build
npm test
```

### 1. 启动交互式红笔审校工作台（Master Proof-Sheet）

```bash
node packages/cli/dist/index.js studio --port 4173
```

工作台默认以极简首屏呈现 **审校透视仪（文档脉络热力带 + 信源金字塔 + 原子断言分布）** 与 **红笔眉批双栏手稿**；支持直接拖入 `.docx` / `.pdf` / `.md` / `.csv` / 图片、一键调用 **L2 公开库验真**，并可一键另存带 **Word / PDF 原生批注** 的副本。

### 2. CLI 命令行审查、L2 公开库验真与另存原生批注版

```bash
# 审查学生作业（默认离线秒出初审与口试追问）
node packages/cli/dist/index.js inspect examples/sample-student-homework/student-essay.md

# 开启 L2 免费公开库联网验真（Crossref/OpenAlex 撤稿检测 + arXiv + URL 存活）
node packages/cli/dist/index.js inspect examples/sample-student-homework/student-essay.md --verify-live

# 审查 Word (.docx) 或 PDF (.pdf) 并另存带原生右侧批注的副本（原件零改动）
node packages/cli/dist/index.js inspect report.docx --export-annotated
node packages/cli/dist/index.js inspect paper.pdf --profile academic-homework --verify-live --export-annotated

# Full 工程模式审查多文档 + 图片二进制取证项目包
node packages/cli/dist/index.js inspect examples/sample-aigc --mode full --profile aigc-creative --out /tmp/demo-full

# 挂载非破坏性外骨骼补丁
node packages/cli/dist/index.js patch add --dir /tmp/demo-full --type risk --summary "占位图待重绘" --content "终版渲染前须去除违规道具。" --confirm

# 对当前仓库执行自身交付自检（对照 SPEC-v0.1 / v0.2 / v0.3 与 PRINCIPLES.md）
node packages/cli/dist/index.js self-check
```

### 3. 可选 L4 BYOK 语义增强

VeriMark 严禁将任何 API Key 写入账本或仓库。如需调用大模型执行深层语境审查，通过环境变量临时传入即可（支持 OpenAI 兼容 / Gemini / Anthropic / Ollama）：

```bash
VERIMARK_PROVIDER=openai-compatible \
VERIMARK_MODEL=gpt-4o-mini \
VERIMARK_API_KEY=your_key_here \
node packages/cli/dist/index.js inspect examples/sample-executive-deck/q4-exec-briefing.md --byok
```

所有模型输出均经过**原文子串锚点防幻觉校验**，在原稿中找不到定位的质疑会被自动丢弃。

### 4. Chrome Manifest V3 网页原地眉批插件

执行 `npm run build` 后，在 Chrome 打开 `chrome://extensions/` → 开启开发者模式 →「加载已解压的扩展程序」→ 选择 `packages/extension/dist/`。可在任意网页原地浮现 Shadow DOM 红笔眉批与微型文档脉络条，支持现场切换修辞豁免与**一键另存离线批注版 `.html`**。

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
│   ├── core/          # 纯 TS 内核（防 SSRF/ZIP 安全模块、单一裁决引擎、证据状态、L1/L2/L4 核验、IPTC/C2PA、DOCX/PDF 原生批注）
│   ├── cli/           # CLI 工具（inspect / studio / patch / self-check）、Node DNS 安全校验、PDF 解析与本地 Studio 服务
│   ├── web/           # Master Proof-Sheet 红笔手稿工作台 + 三套交互式 SVG 透视可视化
│   └── extension/     # Chrome Manifest V3 网页原地红笔眉批浮层插件
├── profiles/          # 7 套与源码全量同步的开放 JSON 审校预设
├── examples/          # 开放演示样本（4 大真实审阅场景 + AIGC 多文档设定与图片取证样本）
├── docs/              # 7 份精简高密度权威文档（索引见 docs/README.md）
│   ├── README.md                    # 文档总目录与权威顺位
│   ├── CHARTER-AND-PRD.md           # 产品总纲、Quick Review / Project Audit 边界与多维任务规划
│   ├── EVIDENCE-AND-RULES.md        # 证据与来源状态标准、三态裁决定义与 C2PA 分级标准
│   ├── ARCHITECTURE-AND-SECURITY.md # 系统架构、W3C/PROV-O 数据模型与 P0 安全机制
│   ├── DESIGN-AND-VIZ.md            # Master Proof-Sheet 视觉规范与阶段 B 语言转译表
│   ├── TRACEABILITY-AND-TESTS.md    # 需求→实现→测试追踪表与回归质量门禁
│   ├── CHANGELOG-AND-LIMITATIONS.md # 版本变更记录、公开已知限制与路线图
│   └── archive/                     # 历史版本规格归档（SPEC-v0.1 ~ SPEC-v0.3）
├── action.yml         # 可复用 GitHub Action 自动外骨骼巡检
├── .github/workflows/ # CI 测试、自身交付自检与 PR 眉批评论
├── tests/             # Vitest 单元测试与安全/治理对抗回归套件
└── .verimark/         # 本工具对自己仓库跑出的自身交付自检外骨骼包
```

---

## 本仓库自身交付自检（Dogfooding）

根目录 [.verimark/](.verimark/) 由 `verimark self-check` 实时运行生成，以 [docs/TRACEABILITY-AND-TESTS.md](docs/TRACEABILITY-AND-TESTS.md)、[docs/EVIDENCE-AND-RULES.md](docs/EVIDENCE-AND-RULES.md) 及历史归档 [docs/archive/SPEC-v0.1.md](docs/archive/SPEC-v0.1.md)、[docs/archive/SPEC-v0.2.md](docs/archive/SPEC-v0.2.md)、[docs/archive/SPEC-v0.3.md](docs/archive/SPEC-v0.3.md) 为基准，反向核验 README 命令与代码实现映射（注：`self-check` 仅检验仓库内部一致性，不替代后续 V0.5 真实世界盲测；完整能力限制见 [docs/CHANGELOG-AND-LIMITATIONS.md](docs/CHANGELOG-AND-LIMITATIONS.md)）：

- [.verimark/audit-report.md](.verimark/audit-report.md)
- [.verimark/effective-overrides.md](.verimark/effective-overrides.md)
- [.verimark/human-signoff.md](.verimark/human-signoff.md)
- [.verimark/report.html](.verimark/report.html)

---

## License

MIT
