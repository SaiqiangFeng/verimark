# VeriMark Decision Engine — 概率分流与确定性决策架构附录

| 文档编号 | 版本 | 更新日期 | 状态 | 权威层级 |
|---|---|---|---|---|
| `DOC-07` | `v0.4.0` | 2026-12-17 | 生效中 | L3 · 可选概率分流架构附录 |

本附录说明 **VeriMark Decision Engine** 的工程定位、三轴路由规则、可插拔概率适配协议（含 `gemini-decision-2` 适配器与 PDF Token 经济策略）、概率校准评估框架及合规边界。

---

## 一、核心定位：横向跨层决策引擎（Horizontal Decision Engine）

VeriMark 的核心价值不是替代人工判断，也不是捆绑任何单一外部模型，而是为文档与交付物审校提供**可复现、可审计、不可绕过红线的分层路由决策系统**：

- **离线零密钥默认优先**：不配置任何外部 API Key 时，VeriMark 的 L1 本地确定性核验、L2 免费公开文献库查证与外骨骼补丁交付保持完整可用。
- **概率模型仅作为可替换的“概率信号发射器”**：任何概率分类模型（如 `gemini-decision-2`、本地轻量分类器或其他云端模型）只通过统一接口 `ProbabilisticTriageAdapter` 输出结构化概率信号 `ProbabilisticSignal`，**绝不直接替 VeriMark 签发最终 `PASS / NEEDS_HUMAN / FAIL` 裁决**。
- **最终路由权永远留在纯代码确定性决策核**：由 [`packages/core/src/decision-engine.ts`](../packages/core/src/decision-engine.ts) 执行严格 Schema 校验、红线支配裁决与三轴路由。

---

## 二、不可违背的三轴决策矩阵与五条工程铁律

### 1. 三轴输入
每条原子断言 `AtomicClaimInput` 进入决策引擎时，同时携带三条正交维度：
1. **风险维度（`riskClass` / `riskProbability`）**：来自概率适配器的风险分类（`low` / `medium` / `high` / `out_of_distribution`）与归一化风险概率。
2. **置信度维度（`confidence`）**：模型对本次分类判断的置信度（`[0, 1]`）。
3. **证据充分性维度（`evidenceSufficiency`）**：由本地确定性规则与 L2 公开库核查提供的硬事实状态（`sufficient_verified` / `cited_unverified` / `insufficient` / `conflicting` / `retracted_or_invalid`）。

### 2. 五条工程铁律（纯代码强制执行）
1. **确定性红线绝对支配**：凡命中 L1 确定性红线（如表格算术加总不平、占比偏离 100%、悬空引文 `[n]`、基准母本禁用红线、内部口径冲突）或 L2 已核实撤稿/冲突来源（`retracted_or_invalid` / `conflicting`），一律路由为 `hard_block` 或 `needs_human`，并记录 `overriddenByDeterministic: true`——**即使外部模型给出 `riskProbability = 0.0, confidence = 1.0`，也绝不允许覆盖放行**。
2. **证据缺口不可被概率置信度豁免**：若断言处于 `insufficient`（缺少出处）或 `cited_unverified`（仅附出处未联网核验），**无论模型多自信、风险估计多低，均禁止进入 `auto_pass`**（最多进入 `spot_check`、`needs_human` 或 `escalate_l4`）。
3. **分布外输入（OOD / `other`）永不自动放行**：分类问题强制包含显式 `other` 选项；凡预测为 `out_of_distribution` 或 `predictedRegister === 'other'`，直接路由至 `needs_human`。
4. **严格输入校验与全闭区间 `[0, 1]` 兼容**：严格校验 `claimId`（`^[A-Za-z0-9_-]{1,64}$` 并且属于本次提交集合）、数值有限性、概率区间与分布之和；兼容 Gemini Decision 2 输出全闭区间 `[0, 1]` 的特性（**不人为断言 `[0.01, 0.99]`**）。凡非法或缺失信号均安全降级并记录 `invalidSignalsRejected`。
5. **按需 L4 深度生成路由（Smart On-Demand L4）**：[`packages/core/src/byok-client.ts`](../packages/core/src/byok-client.ts) 读取 `report.decisionTriage` 后，仅把 `escalate_l4` 与非低风险 `needs_human` 断言送入昂贵生成式 L4 模型；若无须升级断言，则直接跳过 L4 生成调用，节省不必要的高成本推理开销。

| 证据状态 | 概率风险 & 置信度 | 路由动作（`DecisionRouteAction`） | 说明 |
|---|---|---|---|
| 确定性红线 / 撤稿 / 冲突 | 任意（含低风险高置信） | `hard_block` / `needs_human` | 红线强制接管（`DETERMINISTIC_REDLINE` / `CONFIRMED_CONFLICT`） |
| 任意 | 信号缺失 / 校验失败 | `needs_human`（已核则 `spot_check`） | 安全降级（`INVALID_MODEL_SIGNAL`） |
| 任意 | `out_of_distribution` / `other` | `needs_human` | 分布外防误放行（`OUT_OF_DISTRIBUTION`） |
| `insufficient` / `cited_unverified` | 高风险 + 高置信 | `escalate_l4` | 升级深度语义复核并提示补出处 |
| `cited_unverified` | 非高风险 + 高置信 | `spot_check` | 不可自动免检，建议联网查证 |
| `insufficient` | 其他 | `needs_human` | 证据缺口不可豁免（`EVIDENCE_GAP`） |
| `sufficient_verified` | 高风险 + 高置信 | `escalate_l4` | 按需调用深度语义审查 |
| `sufficient_verified` | 低风险 + 高置信 | `auto_pass` | 可免于调用昂贵深度生成模型 |
| `sufficient_verified` | 低风险 + 低置信 / 中风险 | `spot_check` / `needs_human` | 保留人工抽检或复核 |

---

## 三、可插拔 `gemini-decision-2` 适配器与 PDF Token 经济策略

实现于 [`packages/core/src/gemini-decision-adapter.ts`](../packages/core/src/gemini-decision-adapter.ts)，实现了与供应商解耦的 `ProbabilisticTriageAdapter` 协议：

- **独立 REST 端点与鉴权**：直连 `POST https://generativelanguage.googleapis.com/v1beta/decisions`，通过 `x-goog-api-key` 请求头鉴权（绝不放入 URL 查询参数），沿用 `validateByokBaseUrl` 防 SSRF 校验与 `redactSecrets` 错误脱敏。
- **零输出 Token 与共享上下文分批**：单批共享文档上下文并携带结构化 `score`（风险等级）、`choice`（语态分类，强制含 `other`）与 `noul`（是否值得升级 L4）三类问题；返回严格结构化概率且 `total_output_tokens === 0`，内置分批重试、HTTP 429 退避与单批失败局部降级。
- **智能 PDF 处理策略（`selectPdfProcessingStrategy`）**：
  - **纯文字型 PDF**（文本层密度充足、无表格/图表线索）：默认走 `PAGE_TEXT` 模式，避免不必要的页面图像 Token 消耗。
  - **扫描低密度 / 含复杂表格 / 正文引用图表型 PDF**：自动升级为 `PAGE_IMAGE + PAGE_TEXT`（`resolution: 'low' | 'medium'`），防止纯文本抽取丢失双栏、跨行表格或图示上下文。
- **免费层与付费层隐私透明声明**：
  - 免费试用层（未开启 `--decision-paid` 或未勾选付费层级）时，系统显式提示 Google AI Studio 免费层提交内容可能用于改进模型服务，**仅适用于公开或脱敏样本，严禁提交机密/未公开原稿**。
  - 付费 API 层级可通过 `--decision-paid`（CLI）或界面开关标记，隐私声明同步如实记录在 `report.decisionTriage.privacyNotice`。

---

## 四、概率校准与选择性风险评估（Calibration & Selective Risk）

实现于 [`packages/core/src/calibration.ts`](../packages/core/src/calibration.ts)。未经过校准的概率数值仅代表模型内部置信度，**绝不等同于真实正确率**：

- **核心指标**：
  - **Brier Score**：概率预测均方误差（越低越好）。
  - **Log Loss（Cross-Entropy）**：对高置信度错误施加严格惩罚的真概率规则指标（越低越好）。
  - **ECE（Expected Calibration Error）与 Reliability Diagram 分桶**：量化预测概率与实测命中率之间的校准偏差；超过 `0.08` 时自动生成阈值重校准警告。
  - **Selective Risk vs Coverage 曲线**：遍历不同置信度门槛，精确量化“自动放行覆盖率（Coverage）”与“自动放行区错误率（Selective Risk）”的权衡，并给出满足目标风险上限的推荐阈值 `recommendConfidenceThreshold`。
- **模型迁移强制重校准（Model Migration Guard）**：由于 `gemini-decision-2` 采用 spread-aware confidence 与全闭区间 `[0, 1]`，与 `gemini-decision-1` 存在分布差异；升级模型版本或更换分类器时，须通过 `compareModelCalibration` 在带真值验证集上重新校准阈值，并在 `DecisionThresholds.calibrationProfileId` 中登记版本。

---

## 五、明确的合规边界与非目标（Explicit Non-Goals）

1. **严禁蒸馏第三方闭源模型输出训练本地权重**：遵循相关 API 服务条款并保持 VeriMark 架构独立性，本系统**不包含**任何将 Gemini Decisions API 输出蒸馏为本地模型权重的训练管线。
2. **不替代 V0.5 真实世界盲测计划（`PLAN-V05`）**：本模块的单元测试与公开样本实测仅验证路由逻辑、接口协议、延迟与校准计算正确性；真实世界论文/汇报/工程交付包的独立盲评仍严格归属 V0.5 专项，当前绝不提前宣称完成。
3. **严禁提交任何私有或未公开语料进行在线实测**：所有在线烟雾基准测试仅限仓库 `examples/` 下的公开脱敏演示样本。
