# 变更记录、已知限制与路线图（Changelog & Limitations）

| 文档编号 | 版本 | 更新日期 | 状态 | 权威层级 |
|---|---|---|---|---|
| `DOC-06` | `v0.4.1` | 2026-12-17 | 生效中 | L6 · 变更与透明披露 |

---

## 一、版本变更记录（Changelog）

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
  - 修复 `live-verifier.ts` 与 `server.ts` 使用 `redirect: 'follow'` 可能被公网 302 跳转至内网/云元数据地址绕过 SSRF 校验的漏洞；改为 `redirect: 'manual'` 逐跳重检（含 DNS A/AAAA 实解 IP 检查、IPv4 特殊进制/IPv6 内网拦截、最大跳数与流式响应体积上限）。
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

1. **尚未完成独立真实世界盲测**：当前自动化测试覆盖单测、规则正反例、工作流组合与安全对抗，但尚未开展独立真实论文/汇报/全生命周期项目包的盲测评估（计划于 V0.5 专项推进）。
2. **联网来源查证仅验证来源存在，不自动替代语义支撑审查**：Crossref / OpenAlex / arXiv / HTTP 200 命中仅说明文献或网页存在（`source_exists`），是否真正支持作者原句需人工阅读或辅以 AI 深度复核。
3. **C2PA 暂未执行密码学签名与可信 CA 根链验证**：当前仅提取 PNG `caBX` / JPEG `APP11` 容器及 XMP/IPTC 声明，存在伪造或剥离元数据可能。
4. **扫描版图片型 PDF 暂不支持 OCR**：当前 `pdfjs-dist` 仅解析文本层 PDF，纯扫描图片页无法抽取正文。
5. **浏览器静态模式限制**：纯前端模式受浏览器 CORS 限制，无法直接发起跨站网页抓取与公开库探测，需配合本地 `verimark studio` 服务或 CLI 使用。
6. **未做像素级视觉语义审图**：图片检查目前聚焦二进制元数据与人工坐标针脚，不判定画面构图、服饰或人脸细节一致性。

---

## 三、后续路线图

- **V0.5（独立专项）**：**VeriMark 真实世界盲测计划**（独立真实样本库、对抗陷阱库、人工盲评与准确率/召回率/漏检率实战报告）。
- **V0.5+（探索深化）**：W3C PROV-O 完整溯源导出、C2PA 密码学验签集成、本地 WASM OCR 与跨文档证据依赖图谱。
