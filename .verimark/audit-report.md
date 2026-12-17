# VeriMark 真实性审查与交付报告

- **报告编号**：`rep_136zxr9`
- **生成时间**：2026-12-17T07:29:33.316Z
- **审查模式**：`full` ｜ **适配模板**：软件与开源项目交付自检（`software-delivery` · 手动指定）
- **整体三态裁决**：**`PASS`**
- **裁决摘要**：在当前已覆盖检查范围内未发现阻断性冲突或未核高危项。

> 注：依据 VeriMark 诚实度原则，本报告绝不输出伪精确百分制总分，所有发现严格区分「确定性规则实证」「图片元数据」与「BYOK 模型推断」。

## 一、五类标注结构统计

| 标注分类 | 数量 | 含义说明 |
|---|---:|---|
| 已实证 (`verified`) | 18 | 已绑定出处、基准映射或元数据实证 |
| 缺出处待核 (`unverified`) | 0 | 硬事实断言缺少来源或卷页链接 |
| 冲突高危 (`conflict`) | 0 | 违背基准红线、文内矛盾或绝对化夸大 |
| 推断与观点 (`inference`) | 0 | 心理臆断、读心语态或主观升华 |
| 来源未明 / 盲区 (`unknown`) | 0 | 图片元数据缺失或引用文件缺失 |

## 三、逐条审查发现（带精确锚点定位）

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 10 行（锚点 `anc_15kzxxc`）｜ **来源**：`deterministic`
- **原文摘录**：> AI 时代产出大增，但人很难逐句复核海量内容。
- **判定依据**：该陈述已附带明确引用标记（[docs/PRINCIPLES.md](docs/PRINCIPLES.md)），支持直接回溯核验。
- **关联证据**：[docs/PRINCIPLES.md](docs/PRINCIPLES.md)

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 10 行（锚点 `anc_0coy0k8`）｜ **来源**：`deterministic`
- **原文摘录**：> `VeriMark` 围绕四条工程原则构建（完整原则见 [docs/PRINCIPLES.md](docs/PRINCIPLES.md)）：
- **判定依据**：该陈述已附带明确引用标记（[docs/PRINCIPLES.md](docs/PRINCIPLES.md)），支持直接回溯核验。
- **关联证据**：[docs/PRINCIPLES.md](docs/PRINCIPLES.md)

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 105 行（锚点 `anc_0bk3a3t`）｜ **来源**：`deterministic`
- **原文摘录**：> 本仓库根目录的 [.verimark/](.verimark/) 目录由 `verimark self-check` 对本仓库自身实时运行生成，以 [docs/SPEC-v0.1.md](docs/SPEC-v0.1.md) 和 [docs/PRINCIPLES.md](docs/PRINCIPLES.md) 为基准，反向核验本 README 宣称的命令与功能映射，并诚实记录了 V0.1 的已知能力边界（如暂不支持 Word/PDF 复杂排版解析与扫描件 OCR、图片暂未做像素级视觉语义审图）。
- **判定依据**：该陈述已附带明确引用标记（[docs/SPEC-v0.1.md](docs/SPEC-v0.1.md)、[docs/PRINCIPLES.md](docs/PRINCIPLES.md)），支持直接回溯核验。
- **关联证据**：[docs/SPEC-v0.1.md](docs/SPEC-v0.1.md)；[docs/PRINCIPLES.md](docs/PRINCIPLES.md)

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 108 行（锚点 `anc_1mctess`）｜ **来源**：`deterministic`
- **原文摘录**：> - [.verimark/audit-report.md](.verimark/audit-report.md)
- **判定依据**：该陈述已附带明确引用标记（[.verimark/audit-report.md](.verimark/audit-report.md)），支持直接回溯核验。
- **关联证据**：[.verimark/audit-report.md](.verimark/audit-report.md)

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 109 行（锚点 `anc_1uu9dlg`）｜ **来源**：`deterministic`
- **原文摘录**：> - [.verimark/effective-overrides.md](.verimark/effective-overrides.md)
- **判定依据**：该陈述已附带明确引用标记（[.verimark/effective-overrides.md](.verimark/effective-overrides.md)），支持直接回溯核验。
- **关联证据**：[.verimark/effective-overrides.md](.verimark/effective-overrides.md)

### [已实证 · INFO] 已绑定出处 / 可追溯依据
- **位置**：`README.md` 第 110 行（锚点 `anc_10qqmsz`）｜ **来源**：`deterministic`
- **原文摘录**：> - [.verimark/human-signoff.md](.verimark/human-signoff.md)
- **判定依据**：该陈述已附带明确引用标记（[.verimark/human-signoff.md](.verimark/human-signoff.md)），支持直接回溯核验。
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

## 四、审查覆盖范围与盲区自检（强制声明）

### 本次已覆盖
- 离线确定性断言、引文绑定、绝对化措辞与文内数值自洽检查（覆盖 3 份文本文档）
- 高权威基准红线/黑名单反向回扫与跨文档一致性比对

### 本次未覆盖 / 能力边界
- 未配置 BYOK 大模型 API：未执行深层语义逻辑核查、隐性语境冲突推理与反方压力测试。
- 未开启实时联网检索：外部史料、论文原文与实时数据真伪需点击卡片内的检索链接或开启联网 API 后进一步考据。
