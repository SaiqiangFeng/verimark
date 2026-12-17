# VeriMark V0.1 权威规格基准（Authoritative Specification）

> 本文档既是 VeriMark V0.1 的产品与技术规格基准，也直接作为本仓库 `verimark self-check` 自身交付检查的 Tier 0 基准文件。

## 核心需求清单（Requirement Traceability Matrix）

| 需求编号 | 模块 | 规格要求 | 预期实现载体 |
|---|---|---|---|
| `SPEC-01` | 核心标注 | 支持对 Markdown、纯文本、HTML 网页、CSV 表格与图片生成带稳定锚点指纹（W3C 风格上下文哈希 + 行号）的实时标注与索引。 | `packages/core/src/parser.ts` |
| `SPEC-02` | 五类标注与三态裁决 | 严格输出五类标注（`verified` / `unverified` / `conflict` / `inference` / `unknown`）与三态总评（`PASS` / `NEEDS_HUMAN` / `FAIL`），严禁输出百分制综合分数。 | `packages/core/src/types.ts`, `packages/core/src/deterministic-engine.ts` |
| `SPEC-03` | 离线确定性取证 | 零 API Key 即可离线运行：抽取年代/数字/引文裸奔断言、检测绝对化夸大词与读心臆断、检测文内数值/年份自洽冲突、检测悬空外部引用。 | `packages/core/src/deterministic-engine.ts` |
| `SPEC-04` | 图片二进制取证 | 纯 TypeScript 解析 PNG（`tEXt`/`iTXt`/`zTXt` 的 SD/ComfyUI/NovelAI 参数块）、JPEG（EXIF 相机标签 / XMP / C2PA）与 WebP 元数据，诚实区分实证元数据与元数据缺失。 | `packages/core/src/image-forensics.ts` |
| `SPEC-05` | 自适配与规则定制 | 内置 6 套项目审查模板（文章、学术作业、工作汇报、AIGC 创作、软件交付、自定义），自动侦测推荐，支持用户自由开关与新增自定义规则。 | `packages/core/src/profiles.ts`, `profiles/` |
| `SPEC-06` | 双版本可选模式 | 同一工作台与 CLI 支持 `lite`（轻量初始版）与 `full`（满载专业版）自由切换；Full 模式提供权威层级基准红线回扫、跨文档资产 ID/表格核对与多角色视角。 | `packages/core/src/deterministic-engine.ts`, `packages/web/src/app.ts` |
| `SPEC-07` | 下一步行动闭环 | 用户点击任意标注展开详情后，可触发「开展下一步考据」（离线生成权威检索包 / BYOK 深度核查）或「安全改写」（语态降级 / 补全限定 / 对齐基准的 Diff 预览）。 | `packages/core/src/actions.ts`, `packages/core/src/byok-client.ts` |
| `SPEC-08` | BYOK 模型无关与防幻觉 | 支持用户自带 OpenAI 兼容 / Gemini / Anthropic / Ollama API；所有 AI 语义发现必须通过原文精确子串校验，找不到原文定位的质疑一律丢弃；API Key 严禁写入项目账本或 Git。 | `packages/core/src/byok-client.ts` |
| `SPEC-09` | 非破坏性外骨骼补丁 | 绝不自动覆盖原文件；支持挂载 4 类独立补丁（`note` / `evidence` / `risk` / `fix`），生成开放格式 `.verimark/` 配件包（`report.json`、`audit-report.md`、`patches/`、`effective-overrides.md`、`human-signoff.md`、离线 `report.html`）。 | `packages/core/src/exoskeleton.ts` |
| `SPEC-10` | 交互式 Web 工作台 | 提供本地 Web 工作室，包含概览图表、文档风险热力条、4 种批注视觉模式切换（下划线 / 高亮徽章 / 边栏点 / 图片坐标针脚）、可展开证据与改写面板及外骨骼导出。 | `packages/web/` |
| `SPEC-11` | Chrome 插件原型 | 提供可加载的 Manifest V3 浏览器插件原型，利用 Shadow DOM 对当前网页正文与图片注入实时标注和浮动索引抽屉。 | `packages/extension/` |
| `SPEC-12` | 自身交付自检 | 提供 `verimark self-check` 命令，将本仓库 `README.md` 对照 `docs/archive/SPEC-v0.1.md`、`docs/PRINCIPLES.md` 与源码/测试执行完整交付检查，产出公开 `.verimark/` 配件包。 | `packages/cli/src/index.ts`, `.verimark/` |
