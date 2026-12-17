# 下游防踩坑与外骨骼覆写清单（Effective Constraints & Overrides）

> 生成自 VeriMark 报告 `rep_1neqo64`（2026-12-17T08:27:06.647Z）。原件保持零破坏；向下游团队或下一轮 AI 投喂原稿时，请随附本文件以自动规避已知冲突与边界。

## 1. 高危冲突与生效覆写约束

- 当前未检测到基准红线冲突或文内硬冲突。

## 2. 已挂载的人工外骨骼补丁

- **`patch_note_mxr8hzuf` [说明补丁 · 已人工确认]**（目标：`packages/extension/manifest.json`）：Chrome MV3 插件原型加载说明 — Chrome Manifest V3 插件原型在执行 npm run build 后生成至 packages/extension/dist/，可通过 chrome://extensions 开启开发者模式后「加载已解压的扩展程序」直接体验网页实时 Shadow DOM 标注。
- **`patch_risk_mxr8hy3f` [风险补丁 · 已人工确认]**（目标：`README.md`）：V0.2 文档解析边界声明（扫描版 OCR） — V0.2 引擎已原生支持 Markdown、纯文本、HTML、CSV、Word（.docx 原生批注另存）、文本层 PDF（原生便签批注另存）与常见图片二进制取证；纯扫描件图片型 PDF 的 OCR 识别计划在后续版本补齐。
- **`patch_risk_mxr8hyz5` [风险补丁 · 已人工确认]**（目标：`packages/core/src/image-forensics.ts`）：V0.1 图片审图边界说明 — 纯离线模式仅提取并核验图片二进制元数据（PNG tEXt/iTXt/zTXt、JPEG EXIF/XMP/C2PA、WebP），不执行像素级视觉语义审图；当元数据已被社交平台清洗时，系统诚实标记为来源未明（unknown）而非臆造 AI 比例。

## 3. 未覆写但需保持警惕的审查盲区

- 未开启 L2 免费公开库联网验真：文内 DOI/参考文献/URL 仅完成离线结构与域名初评，点击「联网验真」可零 API Key 实查 Crossref/OpenAlex/arXiv（含撤稿检测）与链接存活。
- 未配置 BYOK 大模型 API：未执行 L4 深层语义逻辑核查、隐性语境冲突推理与反方压力测试。
