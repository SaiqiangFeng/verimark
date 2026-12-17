# VeriMark V0.2 权威规格基准（Authoritative Specification）

> 本文档定义 VeriMark V0.2 在 V0.1 全部基线能力之上的方法论与工程升级规格，并作为本仓库 `verimark self-check` 的 Tier 0 基准文件。

## V0.2 新增核心规格清单（Requirement Traceability Matrix）

| 需求编号 | 模块 | 规格要求 | 预期实现载体 |
|---|---|---|---|
| `SPEC-13` | 文体识别与艺术性豁免 | 自动识别文档文体（硬事实/学术/评论/文学创作/技术规格）与句子话语模态（事实断言/观点论证/文学修辞），在文学与评论体裁中豁免修辞夸张与叙事心理描写，仅对可证伪事实宣称施加硬验真。 | `packages/core/src/genre.ts` |
| `SPEC-14` | 信源层级与反回声室 | 评估网页/文档信源的可追溯层级（`S0` 一手原典至 `S4` 失效/悬空/伪造），检测匿名转述与二手回声室风险；未联网实查的链接与脚注不得冒充“已实证”，须如实标注为“已附出处·待核验”。 | `packages/core/src/source-provenance.ts` |
| `SPEC-15` | 四大真实场景深度规则 | 针对网页文章、教授审学生作业（引文闭环 + AI 模板套话 vs 自主思考锚点 + 口试追问）、科研员反回声室资料（新增 `research-dossier` 模板 + 统计口径/样本量缺口检测）、高管汇报（表格/文本算术求和与缺分母增长率陷阱检测 + Top 3 灵魂拷问）提供差异化规则与学霸眉批。 | `packages/core/src/deterministic-engine.ts`, `packages/core/src/scholar-notes.ts`, `profiles/research-dossier.json` |
| `SPEC-16` | L2 免费公开库联网验真 | 默认离线秒出初审，提供可选开启的 L2 联网验真器（零 API Key）：调用 Crossref / OpenAlex / arXiv 核验学术 DOI 与论文真实性，执行 SSRF 安全的 URL 存活与页面作者/出处元信息探测。 | `packages/core/src/live-verifier.ts` |
| `SPEC-17` | `.docx` / `.pdf` 解析与原生批注版导出 | 支持读取 Word（`.docx`）与 PDF（`.pdf`）原文，并可非破坏性另存为带 Word 原生右侧批注（`word/comments.xml`）的 `*.verimark-annotated.docx` 与带原生 PDF 批注便签/摘要页的 `*.verimark-annotated.pdf`。 | `packages/core/src/office-formats.ts`, `packages/cli/src/pdf-reader.ts` |
| `SPEC-18` | 清北学霸笔记式外挂 UX | Web 工作台与 Chrome MV3 插件同步升级为“30 秒学霸总览卡 + 双栏原文/侧边精炼眉批 + 关键追问清单 + 一键另存离线/原生批注版”。 | `packages/web/src/app.ts`, `packages/extension/src/content.ts` |
| `SPEC-19` | GitHub Action 自动外骨骼巡检 | 提供可复用 Composite Action 与仓库巡检 Workflow，在 Push/PR 自动执行 `verimark inspect` / `self-check`，输出三态裁决与学霸眉批到 Job Summary / PR 评论并归档 `.verimark/`。 | `action.yml`, `.github/workflows/verimark-audit.yml` |
