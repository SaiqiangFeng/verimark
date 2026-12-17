# VeriMark 真实性审查与交付报告

- **报告编号**：`rep_1neqo64`
- **生成时间**：2026-12-17T08:27:06.647Z
- **审查模式**：`full` ｜ **适配模板**：软件与开源项目交付自检（`software-delivery` · 手动指定）
- **整体三态裁决**：**`PASS`**
- **体裁与豁免**：技术规格 / 工程文档体裁（严格事实核验）
- **裁决摘要**：在当前已覆盖检查范围内未发现阻断性冲突或未核高危项。

> 注：依据 VeriMark 诚实度原则，本报告绝不输出伪精确百分制总分或伪造 AI 占比，所有发现严格区分「L1 确定性核验」「L2 公开库实查」「L3 写作信号」「图片元数据」与「L4 BYOK 模型推断」。

## 零、审校总览 · 30 秒透视（Editorial X-Ray）

- **一句话结论**：当前已覆盖规则下整体逻辑平稳（含 0 处具身/自主思考锚点），如需核验外部链接真伪可一键开启 L2 联网验真。
- **信源成色与回声室态势**：全文未检测到任何外部链接、DOI 或参考文献，事实主张处于“无源闭环”状态。（S0 一手 0 ｜ S1 专业二手 0 ｜ S2 具名专栏 0 ｜ S3 匿名转述 0 ｜ S4 失效/疑假 0）
- **原子断言落地拆解（共 75 句）**：可核查断言 75 条（已实证/附源 30 ｜ 待核实 0 ｜ 冲突高危 0）｜ 修辞/非事实豁免 0 句
- **思考含金量信号对照**：自主/具身思考锚点 0 处 vs 高频模板套话信号 1 处（透明信号，非 AI 率定罪）

### 建议审阅追问清单
1. **如果这篇材料的核心前提有一个关键反例，它最可能出现在哪一环节？本文是否主动给出了反方证据？**
   - *追问逻辑*：检视论证是否具备可证伪性与反方视角。

## 一、五类标注结构统计

| 标注分类 | 数量 | 含义说明 |
|---|---:|---|
| 已实证 / 已附出处 (`verified`) | 30 | 已绑定出处、L2 实查确认、基准映射或元数据实证 |
| 缺出处待核 (`unverified`) | 0 | 硬事实断言缺少来源、缺基数或统计口径缺项 |
| 冲突高危 (`conflict`) | 0 | 孤立/伪造引文、算术不平、违背基准红线或绝对化夸大 |
| 推断与写作信号 (`inference`) | 0 | 心理臆断、模板套话聚集信号或结构缺项 |
| 来源未明 / 盲区 (`unknown`) | 0 | 图片元数据缺失或引用文件缺失 |

## 三、逐条审查发现（带精确锚点定位）

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 29 行（锚点 `anc_1my3zxc`）｜ **来源**：`deterministic`
- **原文摘录**：> VeriMark 不是提示词套壳，而是在轻量化架构内扎实落地多项事实核查与数字溯源标准（详见 [docs/SPEC-v0.1.md](docs/SPEC-v0.1.md)、[docs/SPEC-v0.2.md](docs/SPEC-v0.2.md)、[docs/SPEC-v0.3.md](docs/SPEC-v0.3.md) 与 [docs/PRINCIPLES.md](docs/PRINCIPLES.md)）：
- **判定依据**：该陈述已附带明确本地/原典引用标记（[docs/SPEC-v0.1.md](docs/SPEC-v0.1.md)、[docs/SPEC-v0.2.md](docs/SPEC-v0.2.md)），支持直接回溯核验。
- **关联证据**：[docs/SPEC-v0.1.md](docs/SPEC-v0.1.md)；[docs/SPEC-v0.2.md](docs/SPEC-v0.2.md)；[docs/SPEC-v0.3.md](docs/SPEC-v0.3.md)；[docs/PRINCIPLES.md](docs/PRINCIPLES.md)；详见

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 44 行（锚点 `anc_1cfbehm`）｜ **来源**：`deterministic`
- **原文摘录**：> | **高管审季度呈报** | `executive-report` | 表格分项加总与占比之和硬验算 + 缺分母高增长陷阱（见 [q4-exec-briefing.md](examples/sample-executive-deck/q4-exec-briefing.md)）+ 计划冒充完成 + 会上 Top 3 追问 |
- **判定依据**：该陈述已附带明确本地/原典引用标记（[q4-exec-briefing.md](examples/sample-executive-deck/q4-exec-briefing.md)），支持直接回溯核验。
- **关联证据**：[q4-exec-briefing.md](examples/sample-executive-deck/q4-exec-briefing.md)

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 151 行（锚点 `anc_0d99fu4`）｜ **来源**：`deterministic`
- **原文摘录**：> 根目录 [.verimark/](.verimark/) 由 `verimark self-check` 对本仓库自身实时运行生成，以 [docs/SPEC-v0.1.md](docs/SPEC-v0.1.md)、[docs/SPEC-v0.2.md](docs/SPEC-v0.2.md)、[docs/SPEC-v0.3.md](docs/SPEC-v0.3.md) 和 [docs/PRINCIPLES.md](docs/PRINCIPLES.md) 为权威基准，反向核验本 README 宣称的命令与代码实现映射，并透明披露当前能力边界（如扫描版图片型 PDF 暂未集成 OCR、C2PA 暂做元数据声明提取而非 CA 证书链密码学验签）：
- **判定依据**：该陈述已附带明确本地/原典引用标记（[docs/SPEC-v0.1.md](docs/SPEC-v0.1.md)、[docs/SPEC-v0.2.md](docs/SPEC-v0.2.md)），支持直接回溯核验。
- **关联证据**：[docs/SPEC-v0.1.md](docs/SPEC-v0.1.md)；[docs/SPEC-v0.2.md](docs/SPEC-v0.2.md)；[docs/SPEC-v0.3.md](docs/SPEC-v0.3.md)；[docs/PRINCIPLES.md](docs/PRINCIPLES.md)

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 153 行（锚点 `anc_1ij19vg`）｜ **来源**：`deterministic`
- **原文摘录**：> - [.verimark/audit-report.md](.verimark/audit-report.md)
- **判定依据**：该陈述已附带明确本地/原典引用标记（[.verimark/audit-report.md](.verimark/audit-report.md)），支持直接回溯核验。
- **关联证据**：[.verimark/audit-report.md](.verimark/audit-report.md)

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 154 行（锚点 `anc_11y5wpu`）｜ **来源**：`deterministic`
- **原文摘录**：> - [.verimark/effective-overrides.md](.verimark/effective-overrides.md)
- **判定依据**：该陈述已附带明确本地/原典引用标记（[.verimark/effective-overrides.md](.verimark/effective-overrides.md)），支持直接回溯核验。
- **关联证据**：[.verimark/effective-overrides.md](.verimark/effective-overrides.md)

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 155 行（锚点 `anc_0p8g5fu`）｜ **来源**：`deterministic`
- **原文摘录**：> - [.verimark/human-signoff.md](.verimark/human-signoff.md)
- **判定依据**：该陈述已附带明确本地/原典引用标记（[.verimark/human-signoff.md](.verimark/human-signoff.md)），支持直接回溯核验。
- **关联证据**：[.verimark/human-signoff.md](.verimark/human-signoff.md)

### [已实证 · INFO] 规格已映射实证（SPEC-01）
- **位置**：`docs/SPEC-v0.1.md` 第 9 行（锚点 `anc_0yj7e6b`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-01` | 核心标注 | 支持对 Markdown、纯文本、HTML 网页、CSV 表格与图片生成带稳定锚点指纹（W3C 风格上下文哈希 + 行号）的实时标注与索引。 | `packages/core/src/parser.ts` |
- **判定依据**：SPEC-01 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/parser.ts

### [已实证 · INFO] 规格已映射实证（SPEC-02）
- **位置**：`docs/SPEC-v0.1.md` 第 10 行（锚点 `anc_0yb9x6n`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-02` | 五类标注与三态裁决 | 严格输出五类标注（`verified` / `unverified` / `conflict` / `inference` / `unknown`）与三态总评（`PASS` / `NEEDS_HUMAN` / `FAIL`），严禁输出百分制综合分数。 | `packages/core/src/types.ts`, `packages/core/src/deterministic-engine.ts` |
- **判定依据**：SPEC-02 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/types.ts；packages/core/src/deterministic-engine.ts

### [已实证 · INFO] 规格已映射实证（SPEC-03）
- **位置**：`docs/SPEC-v0.1.md` 第 11 行（锚点 `anc_120ip9f`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-03` | 离线确定性取证 | 零 API Key 即可离线运行：抽取年代/数字/引文裸奔断言、检测绝对化夸大词与读心臆断、检测文内数值/年份自洽冲突、检测悬空外部引用。 | `packages/core/src/deterministic-engine.ts` |
- **判定依据**：SPEC-03 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/deterministic-engine.ts

### [已实证 · INFO] 规格已映射实证（SPEC-04）
- **位置**：`docs/SPEC-v0.1.md` 第 12 行（锚点 `anc_0d6ci26`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-04` | 图片二进制取证 | 纯 TypeScript 解析 PNG（`tEXt`/`iTXt`/`zTXt` 的 SD/ComfyUI/NovelAI 参数块）、JPEG（EXIF 相机标签 / XMP / C2PA）与 WebP 元数据，诚实区分实证元数据与元数据缺失。 | `packages/core/src/image-forensics.ts` |
- **判定依据**：SPEC-04 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/image-forensics.ts

### [已实证 · INFO] 规格已映射实证（SPEC-05）
- **位置**：`docs/SPEC-v0.1.md` 第 13 行（锚点 `anc_1078mnq`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-05` | 自适配与规则定制 | 内置 6 套项目审查模板（文章、学术作业、工作汇报、AIGC 创作、软件交付、自定义），自动侦测推荐，支持用户自由开关与新增自定义规则。 | `packages/core/src/profiles.ts`, `profiles/` |
- **判定依据**：SPEC-05 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/profiles.ts；profiles/

### [已实证 · INFO] 规格已映射实证（SPEC-06）
- **位置**：`docs/SPEC-v0.1.md` 第 14 行（锚点 `anc_0asyvm8`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-06` | 双版本可选模式 | 同一工作台与 CLI 支持 `lite`（轻量初始版）与 `full`（满载专业版）自由切换；Full 模式提供权威层级基准红线回扫、跨文档资产 ID/表格核对与多角色视角。 | `packages/core/src/deterministic-engine.ts`, `packages/web/src/app.ts` |
- **判定依据**：SPEC-06 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/deterministic-engine.ts；packages/web/src/app.ts

### [已实证 · INFO] 规格已映射实证（SPEC-07）
- **位置**：`docs/SPEC-v0.1.md` 第 15 行（锚点 `anc_0whnhoi`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-07` | 下一步行动闭环 | 用户点击任意标注展开详情后，可触发「开展下一步考据」（离线生成权威检索包 / BYOK 深度核查）或「安全改写」（语态降级 / 补全限定 / 对齐基准的 Diff 预览）。 | `packages/core/src/actions.ts`, `packages/core/src/byok-client.ts` |
- **判定依据**：SPEC-07 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/actions.ts；packages/core/src/byok-client.ts

### [已实证 · INFO] 规格已映射实证（SPEC-08）
- **位置**：`docs/SPEC-v0.1.md` 第 16 行（锚点 `anc_16pcje1`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-08` | BYOK 模型无关与防幻觉 | 支持用户自带 OpenAI 兼容 / Gemini / Anthropic / Ollama API；所有 AI 语义发现必须通过原文精确子串校验，找不到原文定位的质疑一律丢弃；API Key 严禁写入项目账本或 Git。 | `packages/core/src/byok-client.ts` |
- **判定依据**：SPEC-08 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/byok-client.ts

### [已实证 · INFO] 规格已映射实证（SPEC-09）
- **位置**：`docs/SPEC-v0.1.md` 第 17 行（锚点 `anc_0dz1pck`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-09` | 非破坏性外骨骼补丁 | 绝不自动覆盖原文件；支持挂载 4 类独立补丁（`note` / `evidence` / `risk` / `fix`），生成开放格式 `.verimark/` 配件包（`report.json`、`audit-report.md`、`patches/`、`effective-overrides.md`、`human-signoff.md`、离线 `report.html`）。 | `packages/core/src/exoskeleton.ts` |
- **判定依据**：SPEC-09 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/exoskeleton.ts

### [已实证 · INFO] 规格已映射实证（SPEC-10）
- **位置**：`docs/SPEC-v0.1.md` 第 18 行（锚点 `anc_1u62kwi`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-10` | 交互式 Web 工作台 | 提供本地 Web 工作室，包含概览图表、文档风险热力条、4 种批注视觉模式切换（下划线 / 高亮徽章 / 边栏点 / 图片坐标针脚）、可展开证据与改写面板及外骨骼导出。 | `packages/web/` |
- **判定依据**：SPEC-10 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/web/

### [已实证 · INFO] 规格已映射实证（SPEC-11）
- **位置**：`docs/SPEC-v0.1.md` 第 19 行（锚点 `anc_0htkizf`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-11` | Chrome 插件原型 | 提供可加载的 Manifest V3 浏览器插件原型，利用 Shadow DOM 对当前网页正文与图片注入实时标注和浮动索引抽屉。 | `packages/extension/` |
- **判定依据**：SPEC-11 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/extension/

### [已实证 · INFO] 规格已映射实证（SPEC-12）
- **位置**：`docs/SPEC-v0.1.md` 第 20 行（锚点 `anc_1muvuku`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-12` | 自身交付自检 | 提供 `verimark self-check` 命令，将本仓库 `README.md` 对照 `docs/SPEC-v0.1.md`、`docs/PRINCIPLES.md` 与源码/测试执行完整交付检查，产出公开 `.verimark/` 配件包。 | `packages/cli/src/index.ts`, `.verimark/` |
- **判定依据**：SPEC-12 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/cli/src/index.ts；.verimark/

### [已实证 · INFO] 规格已映射实证（SPEC-13）
- **位置**：`docs/SPEC-v0.2.md` 第 9 行（锚点 `anc_1dnwtlx`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-13` | 文体识别与艺术性豁免 | 自动识别文档文体（硬事实/学术/评论/文学创作/技术规格）与句子话语模态（事实断言/观点论证/文学修辞），在文学与评论体裁中豁免修辞夸张与叙事心理描写，仅对可证伪事实宣称施加硬验真。 | `packages/core/src/genre.ts` |
- **判定依据**：SPEC-13 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/genre.ts

### [已实证 · INFO] 规格已映射实证（SPEC-14）
- **位置**：`docs/SPEC-v0.2.md` 第 10 行（锚点 `anc_0n3c43y`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-14` | 信源层级与反回声室 | 评估网页/文档信源的可追溯层级（`S0` 一手原典至 `S4` 失效/悬空/伪造），检测匿名转述与二手回声室风险；未联网实查的链接与脚注不得冒充“已实证”，须如实标注为“已附出处·待核验”。 | `packages/core/src/source-provenance.ts` |
- **判定依据**：SPEC-14 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/source-provenance.ts

### [已实证 · INFO] 规格已映射实证（SPEC-15）
- **位置**：`docs/SPEC-v0.2.md` 第 11 行（锚点 `anc_12qn2md`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-15` | 四大真实场景深度规则 | 针对网页文章、教授审学生作业（引文闭环 + AI 模板套话 vs 自主思考锚点 + 口试追问）、科研员反回声室资料（新增 `research-dossier` 模板 + 统计口径/样本量缺口检测）、高管汇报（表格/文本算术求和与缺分母增长率陷阱检测 + Top 3 灵魂拷问）提供差异化规则与精炼眉批。 | `packages/core/src/deterministic-engine.ts`, `packages/core/src/scholar-notes.ts`, `profiles/research-dossier.json` |
- **判定依据**：SPEC-15 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/deterministic-engine.ts；packages/core/src/scholar-notes.ts；profiles/research-dossier.json

### [已实证 · INFO] 规格已映射实证（SPEC-16）
- **位置**：`docs/SPEC-v0.2.md` 第 12 行（锚点 `anc_0qumtjx`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-16` | L2 免费公开库联网验真 | 默认离线秒出初审，提供可选开启的 L2 联网验真器（零 API Key）：调用 Crossref / OpenAlex / arXiv 核验学术 DOI 与论文真实性，执行 SSRF 安全的 URL 存活与页面作者/出处元信息探测。 | `packages/core/src/live-verifier.ts` |
- **判定依据**：SPEC-16 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/live-verifier.ts

### [已实证 · INFO] 规格已映射实证（SPEC-17）
- **位置**：`docs/SPEC-v0.2.md` 第 13 行（锚点 `anc_06k3ism`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-17` | `.docx` / `.pdf` 解析与原生批注版导出 | 支持读取 Word（`.docx`）与 PDF（`.pdf`）原文，并可非破坏性另存为带 Word 原生右侧批注（`word/comments.xml`）的 `*.verimark-annotated.docx` 与带原生 PDF 批注便签/摘要页的 `*.verimark-annotated.pdf`。 | `packages/core/src/office-formats.ts`, `packages/cli/src/pdf-reader.ts` |
- **判定依据**：SPEC-17 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/office-formats.ts；packages/cli/src/pdf-reader.ts

### [已实证 · INFO] 规格已映射实证（SPEC-18）
- **位置**：`docs/SPEC-v0.2.md` 第 14 行（锚点 `anc_090eie4`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-18` | 眉批手记式外挂 UX | Web 工作台与 Chrome MV3 插件同步升级为“30 秒审校总览 + 双栏原文/侧边精炼眉批 + 关键追问清单 + 一键另存离线/原生批注版”。 | `packages/web/src/app.ts`, `packages/extension/src/content.ts` |
- **判定依据**：SPEC-18 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/web/src/app.ts；packages/extension/src/content.ts

### [已实证 · INFO] 规格已映射实证（SPEC-19）
- **位置**：`docs/SPEC-v0.2.md` 第 15 行（锚点 `anc_1guz95e`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-19` | GitHub Action 自动外骨骼巡检 | 提供可复用 Composite Action 与仓库巡检 Workflow，在 Push/PR 自动执行 `verimark inspect` / `self-check`，输出三态裁决与审校眉批到 Job Summary / PR 评论并归档 `.verimark/`。 | `action.yml`, `.github/workflows/verimark-audit.yml` |
- **判定依据**：SPEC-19 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：action.yml；.github/workflows/verimark-audit.yml

### [已实证 · INFO] 规格已映射实证（SPEC-20）
- **位置**：`docs/SPEC-v0.3.md` 第 9 行（锚点 `anc_1h1at1g`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-20` | 撤稿论文拦截（Retraction Check） | L2 联网验真器在查询 OpenAlex 与 Crossref 时自动检测论文撤稿状态（`is_retracted` / `update-to: retraction`），将误引已撤稿论文标记为 `S4` 阻断级冲突。 | `packages/core/src/live-verifier.ts` |
- **判定依据**：SPEC-20 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/live-verifier.ts

### [已实证 · INFO] 规格已映射实证（SPEC-21）
- **位置**：`docs/SPEC-v0.3.md` 第 10 行（锚点 `anc_1dgx0g8`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-21` | 原子事实接地密度与法证占比校验 | 借鉴 FActScore 原子断言思路输出可核验断言的「出处覆盖拓扑」（零伪造百分制总分），并新增表格占比列之和偏离 `100%` 的法证算术硬校验。 | `packages/core/src/deterministic-engine.ts`, `packages/core/src/scholar-notes.ts` |
- **判定依据**：SPEC-21 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/deterministic-engine.ts；packages/core/src/scholar-notes.ts

### [已实证 · INFO] 规格已映射实证（SPEC-22）
- **位置**：`docs/SPEC-v0.3.md` 第 11 行（锚点 `anc_110mak2`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-22` | IPTC DigitalSourceType 与 C2PA 深化取证 | 在二进制图片取证引擎中解析 IPTC `DigitalSourceType`（`trainedAlgorithmicMedia` / `digitalCapture`）与 C2PA JUMBF 声明签发方字段。 | `packages/core/src/image-forensics.ts` |
- **判定依据**：SPEC-22 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/image-forensics.ts

### [已实证 · INFO] 规格已映射实证（SPEC-23）
- **位置**：`docs/SPEC-v0.3.md` 第 12 行（锚点 `anc_0rvv8jt`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-23` | SIFT 考据工作流与 W3C 锚点标准 | 将每条标注的「下一步考据」按 SIFT 方法论（核查信源 / 寻找交叉覆盖 / 回溯一手原典）结构化输出，并在锚点数据中输出标准 W3C `TextQuoteSelector`。 | `packages/core/src/actions.ts`, `packages/core/src/parser.ts` |
- **判定依据**：SPEC-23 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/actions.ts；packages/core/src/parser.ts

### [已实证 · INFO] 规格已映射实证（SPEC-24）
- **位置**：`docs/SPEC-v0.3.md` 第 13 行（锚点 `anc_15wrvoo`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-24` | 审校手稿美学与信息初步可视化 | 升级 Web 工作台与 Chrome 外挂为「大师审校红笔手稿（Master Proof-Sheet）」视觉语言：默认收起冗余表单实现轻量首屏、手绘感朱砂红/靛青批注分层与原件清晰区隔，并提供全篇风险拓扑脉搏带（Document Horizon Strip）与 `S0–S4` 信源金字塔 SVG 可视化。 | `packages/web/src/app.ts`, `packages/web/src/styles.css`, `packages/extension/src/content.ts` |
- **判定依据**：SPEC-24 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/web/src/app.ts；packages/web/src/styles；packages/extension/src/content.ts

## 四、审查覆盖范围与盲区自检（强制声明）

### 本次已覆盖
- L1 离线确定性核验：文体模态分流（技术规格 / 工程文档体裁）、信源层级初评（S0–S4）、引文闭环、算术/占比/分母自洽与文内矛盾检查（覆盖 5 份文本文档）
- 高权威基准红线/黑名单反向回扫与跨文档一致性比对

### 本次未覆盖 / 能力边界
- 未开启 L2 免费公开库联网验真：文内 DOI/参考文献/URL 仅完成离线结构与域名初评，点击「联网验真」可零 API Key 实查 Crossref/OpenAlex/arXiv（含撤稿检测）与链接存活。
- 未配置 BYOK 大模型 API：未执行 L4 深层语义逻辑核查、隐性语境冲突推理与反方压力测试。
