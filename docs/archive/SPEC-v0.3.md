# VeriMark V0.3 权威规格基准（Authoritative Specification）

> 本文档定义 VeriMark V0.3 在视觉体验、品牌识别度与领域先进验真成果落地上的升级规格，并作为 `verimark self-check` 的 Tier 0 基准文件。

## V0.3 新增核心规格清单（Requirement Traceability Matrix）

| 需求编号 | 模块 | 规格要求 | 预期实现载体 |
|---|---|---|---|
| `SPEC-20` | 撤稿论文拦截（Retraction Check） | L2 联网验真器在查询 OpenAlex 与 Crossref 时自动检测论文撤稿状态（`is_retracted` / `update-to: retraction`），将误引已撤稿论文标记为 `S4` 阻断级冲突。 | `packages/core/src/live-verifier.ts` |
| `SPEC-21` | 原子事实接地密度与法证占比校验 | 借鉴 FActScore 原子断言思路输出可核验断言的「出处覆盖拓扑」（零伪造百分制总分），并新增表格占比列之和偏离 `100%` 的法证算术硬校验。 | `packages/core/src/deterministic-engine.ts`, `packages/core/src/scholar-notes.ts` |
| `SPEC-22` | IPTC DigitalSourceType 与 C2PA 深化取证 | 在二进制图片取证引擎中解析 IPTC `DigitalSourceType`（`trainedAlgorithmicMedia` / `digitalCapture`）与 C2PA JUMBF 声明签发方字段。 | `packages/core/src/image-forensics.ts` |
| `SPEC-23` | SIFT 考据工作流与 W3C 锚点标准 | 将每条标注的「下一步考据」按 SIFT 方法论（核查信源 / 寻找交叉覆盖 / 回溯一手原典）结构化输出，并在锚点数据中输出标准 W3C `TextQuoteSelector`。 | `packages/core/src/actions.ts`, `packages/core/src/parser.ts` |
| `SPEC-24` | 审校手稿美学与信息初步可视化 | 升级 Web 工作台与 Chrome 外挂为「大师审校红笔手稿（Master Proof-Sheet）」视觉语言：默认收起冗余表单实现轻量首屏、手绘感朱砂红/靛青批注分层与原件清晰区隔，并提供全篇风险拓扑脉搏带（Document Horizon Strip）与 `S0–S4` 信源金字塔 SVG 可视化。 | `packages/web/src/app.ts`, `packages/web/src/styles.css`, `packages/extension/src/content.ts` |
