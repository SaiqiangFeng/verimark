# VeriMark

> **像清北学霸做笔记一样，为文档、文章、学生作业、科研资料、高管报表、网页、Word (`.docx`)、PDF 与图片叠加高含金量的真实性眉批、信源评级与非破坏性外骨骼补丁。**
> 表面极简直观（**Lite 轻量初始版**），底层严谨扎实（**Full 满载专业版**）；默认零 API 离线秒出初审，支持一键 **L2 免费公开库联网验真**（Crossref / OpenAlex / arXiv + URL 存活）与模型无关的 BYOK 增强。

---

## 核心原则与四层验真路径（不装神弄鬼、不做空架子）

AI 时代交付物产出大增，但审阅者的注意力极其稀缺。`VeriMark` 严格遵守七条工程红线（完整原则见 [docs/PRINCIPLES.md](docs/PRINCIPLES.md)）：

1. **三态裁决，绝不输出伪精确百分制分**：只输出 `PASS` / `NEEDS_HUMAN` / `FAIL` 与五类透明分类统计。
2. **绝不伪造“AI 生成率 XX%”**：用可解释的**「自主/具身思考锚点 vs 高频模板套话信号」**对照与**口试追问清单**辅助人工专业把关，而非玄学百分比。
3. **未联网实查的链接绝不冒充已实证**：离线状态下仅标明「已附出处·待核验」；开启 **L2 公开库联网验真** 后，直接查 Crossref / OpenAlex / arXiv 与 URL 存活，将假 DOI / 死链 / 悬空编号精准标为 `S4` 阻断冲突。
4. **先分体裁模态，保护文学与艺术表达**：自动区分硬事实报表、学术作业、观点评论与文学创作；在文学与评论体裁中自动豁免比喻、抒情与叙事心理描写，仅对可证伪事实宣称施加硬验真。
5. **非破坏性外骨骼，可选另存原生批注版**：绝不覆盖原文件；支持在原文档上浮现眉批，并一键另存为带 **Word 原生右侧批注（`*.verimark-annotated.docx`）**、**PDF 原生便签批注（`*.verimark-annotated.pdf`）**、眉批 Markdown 或 `.verimark/` 外骨骼配件包。

### 四类典型真实场景适配

| 审阅角色 | 对应模板（[profiles/](profiles/)） | 核心抓手与 30 秒学霸总览卡 |
|---|---|---|
| **网页文章读者** | `article-essay` | 信源可追溯层级 `S0–S4` + 事实/观点/修辞分流（文学修辞豁免）+ Chrome 原网页侧边眉批外挂 |
| **教授审学生作业** | `academic-homework` | 正文 `[n]` 引文闭环核查 + Crossref/OpenAlex/arXiv 假文献验真 + 自主思考锚点对照 + **口试追问提纲** |
| **科研员审资料/报表** | `research-dossier` | 一手原典（`S0`）vs 匿名转述回声室（`S3`）预警 + 样本量/时间窗/对照组缺项检查 + 独立溯源包 |
| **高管审呈送汇报** | `executive-report` | 表格分项加总算术硬验算 + 缺分母高增长率陷阱（见 [q4-exec-briefing.md](examples/sample-executive-deck/q4-exec-briefing.md)）+ 计划冒充完成 + **会上 Top 3 灵魂拷问** |
| **AIGC / 软件交付** | `aigc-creative` / `software-delivery` | Tier 0 基准黑名单反向回扫、跨文档资产 ID / 表格一致性、PNG/EXIF 二进制取证与 README 规格对齐 |

---

## 快速开始

需要 Node.js >= 20。

```bash
npm install
npm run build
npm test
```

### 1. 启动本地交互式 Web 工作台（清北学霸眉批双栏视图）

```bash
node packages/cli/dist/index.js studio --port 4173
```

工作台内置四大真实场景示例（教授审作业、高管审呈报、科研反回声室、网页散文修辞豁免）以及 AIGC 与软件自检示例，支持拖入 `.docx` / `.pdf` / `.md` / `.csv` / 图片、一键 **🌐 L2 联网验真**，并可一键**另存带 Word/PDF 原生批注的副本**。

### 2. CLI 命令行审查、L2 联网验真与另存原生批注版

```bash
# 审查学生作业（默认离线秒出初审 + 学霸追问）
node packages/cli/dist/index.js inspect examples/sample-student-homework/student-essay.md

# 开启 L2 免费公开库联网验真（零 API Key 查 Crossref/OpenAlex/arXiv + URL 存活）
node packages/cli/dist/index.js inspect examples/sample-student-homework/student-essay.md --verify-live

# 审查 Word (.docx) 或 PDF (.pdf) 并另存带原生右侧批注的副本（原件零改动）
node packages/cli/dist/index.js inspect report.docx --export-annotated
node packages/cli/dist/index.js inspect paper.pdf --profile academic-homework --verify-live --export-annotated

# Full 满载模式审查多文档 + 图片二进制取证项目包
node packages/cli/dist/index.js inspect examples/sample-aigc --mode full --profile aigc-creative --out /tmp/demo-full

# 挂载非破坏性外骨骼补丁
node packages/cli/dist/index.js patch add --dir /tmp/demo-full --type risk --summary "占位图待重绘" --content "终版渲染前须去除违规道具。" --confirm

# 对当前仓库执行自身交付自检（对照 docs/SPEC-v0.1.md、docs/SPEC-v0.2.md 与 docs/PRINCIPLES.md）
node packages/cli/dist/index.js self-check
```

### 3. 可选 L4 BYOK 深度语义审查

`VeriMark` 严禁将任何 API Key 写入项目账本或 Git 仓库。如需调用大模型执行深层语境逻辑核查，通过环境变量传入即可（支持 OpenAI 兼容 / Gemini / Anthropic / Ollama）：

```bash
VERIMARK_PROVIDER=openai-compatible \
VERIMARK_MODEL=gpt-4o-mini \
VERIMARK_API_KEY=your_key_here \
node packages/cli/dist/index.js inspect examples/sample-executive-deck/q4-exec-briefing.md --byok
```

所有 BYOK 输出均经过 **防幻觉原文子串锚点校验**，原文中找不到的模型质疑会被自动拦截丢弃。

### 4. Chrome Manifest V3 网页外挂眉批插件

执行 `npm run build` 后，在 Chrome 打开 `chrome://extensions/` → 开启开发者模式 →「加载已解压的扩展程序」→ 选择 `packages/extension/dist/`。在任意网页一键浮现 Shadow DOM 学霸眉批栏，支持现场切换文学修辞豁免与**一键另存离线批注版 `.html`**。

### 5. GitHub Action 自动外骨骼巡检

本仓库内置可复用的 Composite Action（[action.yml](action.yml)）与自动巡检工作流（[.github/workflows/verimark-audit.yml](.github/workflows/verimark-audit.yml)）。其他仓库可直接引用：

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

## 仓库架构

```text
verimark/
├── packages/
│   ├── core/          # 纯 TS 内核（文体分流、S0-S4 信源、L1-L3 确定性规则、L2 公开库验真、DOCX/PDF 原生批注导出、图片二进制取证、BYOK、外骨骼）
│   ├── cli/           # CLI 工具（inspect / studio / patch / self-check）、PDF 逐页解析与本地 Studio 服务
│   ├── web/           # Lite / Full 清北学霸笔记式交互工作台（30s 总览卡 + 双栏康奈尔眉批 + DOCX/PDF 另存）
│   └── extension/     # Chrome Manifest V3 网页侧边眉批外挂插件
├── profiles/          # 7 套开放 JSON 审查模板（文章 / 作业 / 科研反回声 / 高管汇报 / AIGC / 软件交付 / 自定义）
├── examples/          # 独立构造的开放演示样本（4 大真实场景 + AIGC 设定与真实元数据测试图片）
├── docs/
│   ├── SPEC-v0.1.md   # V0.1 权威规格基准（SPEC-01 ~ SPEC-12）
│   ├── SPEC-v0.2.md   # V0.2 方法论与工程升级规格（SPEC-13 ~ SPEC-19）
│   └── PRINCIPLES.md  # 七条诚实度与工程红线
├── action.yml         # 可复用 GitHub Action 自动外骨骼巡检
├── .github/workflows/ # CI 构建测试、自身交付自检与 PR 眉批评论工作流
├── tests/             # Vitest 自动化测试套件
└── .verimark/         # 本工具对自己仓库跑出的真实交付自检报告与外骨骼补丁包
```

---

## 本仓库自身交付自检（Dogfooding）

本仓库根目录的 [.verimark/](.verimark/) 目录由 `verimark self-check` 对本仓库自身实时运行生成，以 [docs/SPEC-v0.1.md](docs/SPEC-v0.1.md)、[docs/SPEC-v0.2.md](docs/SPEC-v0.2.md) 和 [docs/PRINCIPLES.md](docs/PRINCIPLES.md) 为基准，反向核验本 README 宣称的命令与实现映射，并诚实记录当前能力边界（如扫描版图片型 PDF 暂未集成 OCR、图片暂未做像素级视觉语义审图）：

- [.verimark/audit-report.md](.verimark/audit-report.md)
- [.verimark/effective-overrides.md](.verimark/effective-overrides.md)
- [.verimark/human-signoff.md](.verimark/human-signoff.md)
- [.verimark/report.html](.verimark/report.html)（下载或本地打开即可交互浏览）

---

## License

MIT
