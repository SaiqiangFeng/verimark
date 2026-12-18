# VeriMark 真实性审查与交付报告

- **报告编号**：`rep_0nib3fo`
- **生成时间**：2026-12-18T02:29:20.139Z
- **审查模式**：`full` ｜ **适配模板**：软件与开源项目交付自检（`software-delivery` · 手动指定）
- **整体三态裁决**：**`PASS`**
- **体裁与豁免**：硬事实 / 数据报表体裁（严格事实核验）
- **裁决摘要**：在本次已覆盖检查范围内未发现阻断性冲突或未核高危项（注意：PASS 仅代表当前覆盖范围无阻断，不代表全文获得绝对真实性认证）。

> 注：依据 VeriMark 诚实度原则，本报告绝不输出伪精确百分制总分或伪造 AI 占比，所有发现严格区分「L1 确定性核验」「L2 公开库实查」「L3 写作信号」「图片元数据」与「L4 BYOK 模型推断」。

## 零、审校总览 · 30 秒透视（Editorial X-Ray）

- **一句话结论**：当前已覆盖规则下整体逻辑平稳（含 0 处具身/自主思考锚点），如需核验外部链接真伪可一键开启 L2 联网验真。
- **信源成色与回声室态势**：检出 1 处匿名转述/弱信源（S3）且缺乏一手原典（S0）锚定，处于高回声室失真风险区。（S0 一手 0 ｜ S1 专业二手 0 ｜ S2 具名专栏 0 ｜ S3 匿名转述 1 ｜ S4 失效/疑假 0）
- **原子断言落地拆解（共 151 句）**：可核查断言 151 条（已核实 65 ｜ 已附出处待核验 1 ｜ 缺出处待核 0 ｜ 冲突高危 0）｜ 修辞/非事实豁免 0 句
- **思考含金量信号对照**：自主/具身思考锚点 0 处 vs 高频模板套话信号 1 处（透明信号，非 AI 率定罪）

### 建议审阅追问清单
1. **如果这篇材料的核心前提有一个关键反例，它最可能出现在哪一环节？本文是否主动给出了反方证据？**
   - *追问逻辑*：检视论证是否具备可证伪性与反方视角。

## 一、五类标注结构统计

| 标注分类 | 数量 | 含义说明 |
|---|---:|---|
| 已实证 / 已附出处 (`verified`) | 66 | 已绑定出处、L2 实查确认、基准映射或元数据实证 |
| 缺出处待核 (`unverified`) | 0 | 硬事实断言缺少来源、缺基数或统计口径缺项 |
| 冲突高危 (`conflict`) | 0 | 孤立/伪造引文、算术不平、违背基准红线或绝对化夸大 |
| 推断与写作信号 (`inference`) | 0 | 心理臆断、模板套话聚集信号或结构缺项 |
| 来源未明 / 盲区 (`unknown`) | 0 | 图片元数据缺失或引用文件缺失 |

## 三、逐条审查发现（带精确锚点定位）

### [已实证 · INFO] 已附出处·待核验（外链/文献）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 41 行（锚点 `anc_0wvx1fw`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-C01` | 横向纯代码确定性决策核：风险 × 置信度 × 证据充分性三轴矩阵、确定性红线绝对支配、OOD `other` 防误放行与全 `[0, 1]` 严格 Schema 校验 | P1 | 已实现并测试 | `packages/core/src/decision-engine.ts`, `packages/core/src/types.ts`, `packages/core/src/deterministic-engine.ts`, `tests/decision-engine.test.ts` |
- **判定依据**：该陈述已附带出处标记（[0, 1]），但离线模式下尚未核验目标链接或文献是否真实存在、以及内容是否支持原句；请勿将「已附出处」等同于「已证实」。
- **关联证据**：[0, 1]

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 70 行（锚点 `anc_1r8k7q8`）｜ **来源**：`deterministic`
- **原文摘录**：> > 历史需求 `SPEC-01` ~ `SPEC-24` 继续完整保留于 [archive/SPEC-v0.1.md](archive/SPEC-v0.1.md)、[archive/SPEC-v0.2.md](archive/SPEC-v0.2.md) 与 [archive/SPEC-v0.3.md](archive/SPEC-v0.3.md)，并由 `verimark self-check` 自动回归核验向后兼容。
- **判定依据**：该陈述已附带明确本地/原典引用标记（[archive/SPEC-v0.1.md](archive/SPEC-v0.1.md)、[archive/SPEC-v0.2.md](archive/SPEC-v0.2.md)），支持直接回溯核验。
- **关联证据**：[archive/SPEC-v0.1.md](archive/SPEC-v0.1.md)；[archive/SPEC-v0.2.md](archive/SPEC-v0.2.md)；[archive/SPEC-v0.3.md](archive/SPEC-v0.3.md)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`docs/EVIDENCE-AND-RULES.md` 第 13 行（锚点 `anc_12wyjs0`）｜ **来源**：`deterministic`
- **原文摘录**：> 离线看到一个链接、DOI 或脚注，只说明作者**形式上附了出处**，既不能证明该来源真实存在，更不能证明该来源的内容支持正文断言。
- **判定依据**：该陈述已附带明确本地/原典引用标记（[`types.ts`](../packages/core/src/types.ts)），支持直接回溯核验。
- **关联证据**：[`types.ts`](../packages/core/src/types.ts)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`docs/EVIDENCE-AND-RULES.md` 第 13 行（锚点 `anc_0j1m7wc`）｜ **来源**：`deterministic`
- **原文摘录**：> 因此 VeriMark 在底层数据模型（[`types.ts`](../packages/core/src/types.ts)）中强制引入独立的 **来源核验状态（`SourceVerificationState`）**：
- **判定依据**：该陈述已附带明确本地/原典引用标记（[`types.ts`](../packages/core/src/types.ts)），支持直接回溯核验。
- **关联证据**：[`types.ts`](../packages/core/src/types.ts)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`docs/EVIDENCE-AND-RULES.md` 第 45 行（锚点 `anc_0932g87`）｜ **来源**：`deterministic`
- **原文摘录**：> [`genre.ts`](../packages/core/src/genre.ts) 按内容特征自动识别体裁并在「文学创作 / 观点评论」体裁下对**比喻、抒情、叙事心理描写**启用自动豁免（记入 `exemptedLiterarySentences`），仅对穿插其中的可证伪硬数据、具体年份与网传转述施加事实核验。
- **判定依据**：该陈述已附带明确本地/原典引用标记（[`genre.ts`](../packages/core/src/genre.ts)），支持直接回溯核验。
- **关联证据**：[`genre.ts`](../packages/core/src/genre.ts)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`docs/EVIDENCE-AND-RULES.md` 第 51 行（锚点 `anc_0btrsu5`）｜ **来源**：`deterministic`
- **原文摘录**：> 依据总纲第七章要求，[`image-forensics.ts`](../packages/core/src/image-forensics.ts) 通过 `c2paVerificationStage` 显式区分凭证核验深度，防止将“读到标签”夸大为“密码学证实”：
- **判定依据**：该陈述已附带明确本地/原典引用标记（[`image-forensics.ts`](../packages/core/src/image-forensics.ts)），支持直接回溯核验。
- **关联证据**：[`image-forensics.ts`](../packages/core/src/image-forensics.ts)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`docs/EVIDENCE-AND-RULES.md` 第 64 行（锚点 `anc_0ygwe4m`）｜ **来源**：`deterministic`
- **原文摘录**：> 所有静态模板文件（`profiles/*.json`）均由 [`profiles.ts`](../packages/core/src/profiles.ts) 中的 `BUILTIN_PROFILES` 直接同步生成，并由自动化测试持续校验零语义漂移。
- **判定依据**：该陈述已附带明确本地/原典引用标记（[`profiles.ts`](../packages/core/src/profiles.ts)），支持直接回溯核验。
- **关联证据**：[`profiles.ts`](../packages/core/src/profiles.ts)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`README.md` 第 29 行（锚点 `anc_1lvtivf`）｜ **来源**：`deterministic`
- **原文摘录**：> 基于公开测试与已知限制复核（详见 [docs/CHANGELOG-AND-LIMITATIONS.md](docs/CHANGELOG-AND-LIMITATIONS.md)），VeriMark 坚持透明划界：
- **判定依据**：该陈述已附带明确本地/原典引用标记（[docs/CHANGELOG-AND-LIMITATIONS.md](docs/CHANGELOG-AND-LIMITATIONS.md)、详见），支持直接回溯核验。
- **关联证据**：[docs/CHANGELOG-AND-LIMITATIONS.md](docs/CHANGELOG-AND-LIMITATIONS.md)；详见

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`README.md` 第 39 行（锚点 `anc_1guevpd`）｜ **来源**：`deterministic`
- **原文摘录**：> VeriMark 在轻量化架构内扎实落地多项事实核查、数字溯源与工程安全标准（完整规范见 [docs/README.md](docs/README.md)、[docs/EVIDENCE-AND-RULES.md](docs/EVIDENCE-AND-RULES.md) 与 [docs/ARCHITECTURE-AND-SECURITY.md](docs/ARCHITECTURE-AND-SECURITY.md)）：
- **判定依据**：该陈述已附带明确本地/原典引用标记（[docs/README.md](docs/README.md)、[docs/EVIDENCE-AND-RULES.md](docs/EVIDENCE-AND-RULES.md)），支持直接回溯核验。
- **关联证据**：[docs/README.md](docs/README.md)；[docs/EVIDENCE-AND-RULES.md](docs/EVIDENCE-AND-RULES.md)；[docs/ARCHITECTURE-AND-SECURITY.md](docs/ARCHITECTURE-AND-SECURITY.md)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`README.md` 第 56 行（锚点 `anc_0jcohv3`）｜ **来源**：`deterministic`
- **原文摘录**：> | **周报审核 / 高管审汇报** | `executive-report` | 表格纵横加总、占比之和、利润/比率公式与列表加总硬验算（见 [q4-exec-briefing.md](examples/sample-executive-deck/q4-exec-briefing.md)）+ 缺分母高增长陷阱 + 计划冒充完成 + 会上 Top 3 追问 |
- **判定依据**：该陈述已附带明确本地/原典引用标记（[q4-exec-briefing.md](examples/sample-executive-deck/q4-exec-briefing.md)），支持直接回溯核验。
- **关联证据**：[q4-exec-briefing.md](examples/sample-executive-deck/q4-exec-briefing.md)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`README.md` 第 108 行（锚点 `anc_0sa8flr`）｜ **来源**：`deterministic`
- **原文摘录**：> VeriMark 严禁将任何 API Key 写入账本或仓库，不配置任何密钥即可完整使用离线核验与免费公开库查证。
- **判定依据**：该陈述已附带明确本地/原典引用标记（[docs/DECISION-ENGINE.md](docs/DECISION-ENGINE.md)、详见），支持直接回溯核验。
- **关联证据**：[docs/DECISION-ENGINE.md](docs/DECISION-ENGINE.md)；详见

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`README.md` 第 108 行（锚点 `anc_1aikztm`）｜ **来源**：`deterministic`
- **原文摘录**：> 如需进一步开启可选概率分流（零输出 Token 筛选高风险断言，确定性红线与证据缺口仍由本地代码兜底，架构详见 [docs/DECISION-ENGINE.md](docs/DECISION-ENGINE.md)）或大模型深度语义复核，可通过环境变量临时传入：
- **判定依据**：该陈述已附带明确本地/原典引用标记（[docs/DECISION-ENGINE.md](docs/DECISION-ENGINE.md)、详见），支持直接回溯核验。
- **关联证据**：[docs/DECISION-ENGINE.md](docs/DECISION-ENGINE.md)；详见

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`README.md` 第 176 行（锚点 `anc_1n3kpxl`）｜ **来源**：`deterministic`
- **原文摘录**：> 根目录 [.verimark/](.verimark/) 由 `verimark self-check` 实时运行生成，以 [docs/TRACEABILITY-AND-TESTS.md](docs/TRACEABILITY-AND-TESTS.md)、[docs/EVIDENCE-AND-RULES.md](docs/EVIDENCE-AND-RULES.md) 及历史归档 [docs/archive/SPEC-v0.1.md](docs/archive/SPEC-v0.1.md)、[docs/archive/SPEC-v0.2.md](docs/archive/SPEC-v0.2.md)、[docs/archive/SPEC-v0.3.md](docs/archive/SPEC-v0.3.md) 为基准，反向核验 README 命令与代码实现映射（注：`self-check` 仅检验仓库内部一致性，不替代后续 V0.5 真实世界盲测；公开已知限制见 [docs/CHANGELOG-AND-LIMITATIONS.md](docs/CHANGELOG-AND-LIMITATIONS.md)）：
- **判定依据**：该陈述已附带明确本地/原典引用标记（[docs/TRACEABILITY-AND-TESTS.md](docs/TRACEABILITY-AND-TESTS.md)、[docs/EVIDENCE-AND-RULES.md](docs/EVIDENCE-AND-RULES.md)），支持直接回溯核验。
- **关联证据**：[docs/TRACEABILITY-AND-TESTS.md](docs/TRACEABILITY-AND-TESTS.md)；[docs/EVIDENCE-AND-RULES.md](docs/EVIDENCE-AND-RULES.md)；[docs/archive/SPEC-v0.1.md](docs/archive/SPEC-v0.1.md)；[docs/archive/SPEC-v0.2.md](docs/archive/SPEC-v0.2.md)；[docs/archive/SPEC-v0.3.md](docs/archive/SPEC-v0.3.md)；[docs/CHANGELOG-AND-LIMITATIONS.md](docs/CHANGELOG-AND-LIMITATIONS.md)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`README.md` 第 178 行（锚点 `anc_0wmajy5`）｜ **来源**：`deterministic`
- **原文摘录**：> - [.verimark/audit-report.md](.verimark/audit-report.md)
- **判定依据**：该陈述已附带明确本地/原典引用标记（[.verimark/audit-report.md](.verimark/audit-report.md)），支持直接回溯核验。
- **关联证据**：[.verimark/audit-report.md](.verimark/audit-report.md)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`README.md` 第 179 行（锚点 `anc_0z8b6ix`）｜ **来源**：`deterministic`
- **原文摘录**：> - [.verimark/effective-overrides.md](.verimark/effective-overrides.md)
- **判定依据**：该陈述已附带明确本地/原典引用标记（[.verimark/effective-overrides.md](.verimark/effective-overrides.md)），支持直接回溯核验。
- **关联证据**：[.verimark/effective-overrides.md](.verimark/effective-overrides.md)

### [已实证 · INFO] 已绑定本地/原典出处（可回溯）
- **位置**：`README.md` 第 180 行（锚点 `anc_14nmo6k`）｜ **来源**：`deterministic`
- **原文摘录**：> - [.verimark/human-signoff.md](.verimark/human-signoff.md)
- **判定依据**：该陈述已附带明确本地/原典引用标记（[.verimark/human-signoff.md](.verimark/human-signoff.md)），支持直接回溯核验。
- **关联证据**：[.verimark/human-signoff.md](.verimark/human-signoff.md)

### [已实证 · INFO] 规格已映射实证（V04-A01）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 15 行（锚点 `anc_0vu4876`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-A01` | 防 SSRF 逐跳手动重定向、DNS 实解 IPv4/IPv6/特殊进制拦截、响应体积限制、BYOK 端点校验与密钥脱敏、DOCX 防压缩炸弹与路径穿越 | P0 | 已实现并测试 | `packages/core/src/security.ts`, `packages/cli/src/net-security.ts`, `packages/core/src/live-verifier.ts`, `packages/core/src/byok-client.ts`, `packages/core/src/office-formats.ts`, `packages/cli/src/server.ts`, `tests/security-and-governance.test.ts` |
- **判定依据**：V04-A01 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/security.ts；packages/cli/src/net-security.ts；packages/core/src/live-verifier.ts；packages/core/src/byok-client.ts；packages/core/src/office-formats.ts；packages/cli/src/server.ts；tests/security-and-governance.test.ts

### [已实证 · INFO] 规格已映射实证（V04-A02）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 16 行（锚点 `anc_0ho5c0e`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-A02` | 统一证据与来源核验状态（`cited_unverified` / `source_exists` / `source_supports` / `source_conflicts` / `source_retracted_or_invalid` / `unreachable`），拆分 `citedUnverifiedClaims` 防止未核外链充当已证实 | P0 | 已实现并测试 | `packages/core/src/types.ts`, `packages/core/src/deterministic-engine.ts`, `packages/core/src/live-verifier.ts`, `packages/core/src/scholar-notes.ts`, `packages/core/src/source-provenance.ts`, `tests/security-and-governance.test.ts` |
- **判定依据**：V04-A02 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/types.ts；packages/core/src/deterministic-engine.ts；packages/core/src/live-verifier.ts；packages/core/src/scholar-notes.ts；packages/core/src/source-provenance.ts；tests/security-and-governance.test.ts

### [已实证 · INFO] 规格已映射实证（V04-A03）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 17 行（锚点 `anc_1wel0gp`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-A03` | 抽离单一权威三态裁决引擎并厘清 `PASS` 非全面真实性认证语义，消除多模块重复判定逻辑 | P0 | 已实现并测试 | `packages/core/src/verdict.ts`, `packages/core/src/deterministic-engine.ts`, `packages/core/src/live-verifier.ts`, `packages/core/src/byok-client.ts`, `tests/security-and-governance.test.ts` |
- **判定依据**：V04-A03 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/verdict.ts；packages/core/src/deterministic-engine.ts；packages/core/src/live-verifier.ts；packages/core/src/byok-client.ts；tests/security-and-governance.test.ts

### [已实证 · INFO] 规格已映射实证（V04-A04）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 18 行（锚点 `anc_1br44wb`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-A04` | 显式区分 C2PA 核验深度（`none` / `metadata_declared_only` / `jumbf_box_detected_unverified`），杜绝将元数据读取表述为密码学验签 | P0 | 已实现并测试 | `packages/core/src/image-forensics.ts`, `packages/core/src/deterministic-engine.ts`, `tests/security-and-governance.test.ts` |
- **判定依据**：V04-A04 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/image-forensics.ts；packages/core/src/deterministic-engine.ts；tests/security-and-governance.test.ts

### [已实证 · INFO] 规格已映射实证（V04-A05）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 19 行（锚点 `anc_06cc2gy`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-A05` | 全量同步 7 套 `profiles/*.json` 与 `packages/core/src/profiles.ts`，消除规则描述与诚实度原则的语义漂移 | P0 | 已实现并测试 | `packages/core/src/profiles.ts`, `profiles/academic-homework.json`, `profiles/article-essay.json`, `profiles/executive-report.json`, `profiles/research-dossier.json`, `tests/security-and-governance.test.ts` |
- **判定依据**：V04-A05 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/profiles.ts；profiles/academic-homework.json；profiles/article-essay.json；profiles/executive-report.json；profiles/research-dossier.json；tests/security-and-governance.test.ts

### [已实证 · INFO] 规格已映射实证（V04-A06）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 20 行（锚点 `anc_1mhgrz4`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-A06` | 整理 7 份精简高密度权威文档、归档历史 `SPEC-v0.1..v0.3` 并接入 `self-check` 需求追踪校验 | P0 | 已实现并测试 | `docs/README.md`, `docs/CHARTER-AND-PRD.md`, `docs/EVIDENCE-AND-RULES.md`, `docs/ARCHITECTURE-AND-SECURITY.md`, `docs/DESIGN-AND-VIZ.md`, `docs/TRACEABILITY-AND-TESTS.md`, `docs/CHANGELOG-AND-LIMITATIONS.md`, `docs/archive/SPEC-v0.1.md` |
- **判定依据**：V04-A06 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：docs/README.md；docs/CHARTER-AND-PRD.md；docs/EVIDENCE-AND-RULES.md；docs/ARCHITECTURE-AND-SECURITY.md；docs/DESIGN-AND-VIZ.md；docs/TRACEABILITY-AND-TESTS.md；docs/CHANGELOG-AND-LIMITATIONS.md；docs/archive/SPEC-v0.1.md

### [已实证 · INFO] 规格已映射实证（V04-A07）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 21 行（锚点 `anc_11t9d7y`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-A07` | 建立安全对抗与治理回归测试套件及未来真实世界盲测评估数据结构预留 | P0 | 已实现并测试 | `tests/core.test.ts`, `tests/security-and-governance.test.ts` |
- **判定依据**：V04-A07 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：tests/core.test.ts；tests/security-and-governance.test.ts

### [已实证 · INFO] 规格已映射实证（V04-B01）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 29 行（锚点 `anc_0ad1myt`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-B01` | 6 项正交用户任务组合（核对事实 / 核对数据 / 核对来源 / 检查前后一致 / 发现潜在风险 / 检查交付完整），7 套 Profile 降级为快捷场景预设并保持既有 CLI/API 向后兼容 | P1 | 已实现并测试 | `packages/core/src/tasks.ts`, `packages/core/src/deterministic-engine.ts`, `packages/cli/src/server.ts`, `packages/cli/src/index.ts`, `tests/stage-b-workflow.test.ts` |
- **判定依据**：V04-B01 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/tasks.ts；packages/core/src/deterministic-engine.ts；packages/cli/src/server.ts；packages/cli/src/index.ts；tests/stage-b-workflow.test.ts

### [已实证 · INFO] 规格已映射实证（V04-B02）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 30 行（锚点 `anc_0f5x0cc`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-B02` | 单篇速审（`quick_review`）与项目审计（`project_audit`）独立工作流边界、单篇完整不残缺及多文件温和无损升级引导 | P1 | 已实现并测试 | `packages/core/src/types.ts`, `packages/core/src/deterministic-engine.ts`, `packages/web/src/app.ts`, `tests/stage-b-workflow.test.ts` |
- **判定依据**：V04-B02 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/types.ts；packages/core/src/deterministic-engine.ts；packages/web/src/app.ts；tests/stage-b-workflow.test.ts

### [已实证 · INFO] 规格已映射实证（V04-B03）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 31 行（锚点 `anc_0v56tmu`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-B03` | 审阅行动闭环清单（待处理 / 人工已核实 / 已挂补丁 / 已接受风险 `accepted_risk`），与权威裁决引擎和签核单联动更新 | P1 | 已实现并测试 | `packages/core/src/verdict.ts`, `packages/core/src/exoskeleton.ts`, `packages/web/src/app.ts`, `tests/stage-b-workflow.test.ts` |
- **判定依据**：V04-B03 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/verdict.ts；packages/core/src/exoskeleton.ts；packages/web/src/app.ts；tests/stage-b-workflow.test.ts

### [已实证 · INFO] 规格已映射实证（V04-B04）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 32 行（锚点 `anc_063qbfg`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-B04` | 多文件口径与基准差异对照视图（自动比对跨文件表格指标、资产编号与基准红线，支持点击跳转原文） | P1 | 已实现并测试 | `packages/core/src/comparison.ts`, `packages/core/src/deterministic-engine.ts`, `packages/web/src/app.ts`, `tests/stage-b-workflow.test.ts` |
- **判定依据**：V04-B04 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/comparison.ts；packages/core/src/deterministic-engine.ts；packages/web/src/app.ts；tests/stage-b-workflow.test.ts

### [已实证 · INFO] 规格已映射实证（V04-B05）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 33 行（锚点 `anc_0nwgb8p`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-B05` | 中学生可读默认中文界面（Web Studio + Chrome MV3 扩展同步）、四问题证据卡、仅附出处待核验分段展示与可折叠「查看技术核验明细」 | P1 | 已实现并测试 | `packages/web/src/app.ts`, `packages/web/src/styles.css`, `packages/extension/src/content.ts`, `packages/extension/popup.html`, `tests/stage-b-workflow.test.ts` |
- **判定依据**：V04-B05 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/web/src/app.ts；packages/web/src/styles；packages/extension/src/content.ts；packages/extension/popup.html；tests/stage-b-workflow.test.ts

### [已实证 · INFO] 规格已映射实证（V04-C01）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 41 行（锚点 `anc_0wvx1fw`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-C01` | 横向纯代码确定性决策核：风险 × 置信度 × 证据充分性三轴矩阵、确定性红线绝对支配、OOD `other` 防误放行与全 `[0, 1]` 严格 Schema 校验 | P1 | 已实现并测试 | `packages/core/src/decision-engine.ts`, `packages/core/src/types.ts`, `packages/core/src/deterministic-engine.ts`, `tests/decision-engine.test.ts` |
- **判定依据**：V04-C01 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/decision-engine.ts；packages/core/src/types.ts；packages/core/src/deterministic-engine.ts；tests/decision-engine.test.ts

### [已实证 · INFO] 规格已映射实证（V04-C02）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 42 行（锚点 `anc_0gtjsl4`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-C02` | 可插拔 `gemini-decision-2` REST 适配器（`/v1beta/decisions`、`x-goog-api-key`、零输出 Token、分批重试与 429 退避、防 SSRF 与脱敏）及智能 PDF `PAGE_TEXT` / `PAGE_IMAGE` Token 策略 | P1 | 已实现并测试 | `packages/core/src/gemini-decision-adapter.ts`, `packages/cli/src/index.ts`, `packages/cli/src/server.ts`, `packages/web/src/app.ts`, `tests/decision-engine.test.ts` |
- **判定依据**：V04-C02 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/gemini-decision-adapter.ts；packages/cli/src/index.ts；packages/cli/src/server.ts；packages/web/src/app.ts；tests/decision-engine.test.ts

### [已实证 · INFO] 规格已映射实证（V04-C03）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 43 行（锚点 `anc_079tiq5`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-C03` | 概率校准与选择性风险评估工具链（Brier Score、Log Loss、ECE、Reliability Diagram 分桶、Selective Risk/Coverage 曲线与模型迁移对比） | P1 | 已实现并测试 | `packages/core/src/calibration.ts`, `docs/DECISION-ENGINE.md`, `tests/decision-engine.test.ts` |
- **判定依据**：V04-C03 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/calibration.ts；docs/DECISION-ENGINE.md；tests/decision-engine.test.ts

### [已实证 · INFO] 规格已映射实证（V04-C04）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 44 行（锚点 `anc_07rzaof`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-C04` | 按需 L4 智能升级路由（仅对高风险/低置信升级断言聚焦送审，零升级断言时跳过高成本深度生成调用） | P1 | 已实现并测试 | `packages/core/src/byok-client.ts`, `packages/cli/src/server.ts`, `tests/decision-engine.test.ts` |
- **判定依据**：V04-C04 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/byok-client.ts；packages/cli/src/server.ts；tests/decision-engine.test.ts

### [已实证 · INFO] 规格已映射实证（V04-D01）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 52 行（锚点 `anc_1pztnwz`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-D01` | Node 20 PDF 兼容性垫片（`Promise.withResolvers` / `URL.parse`）、多文件目录单份解析失败容错隔离、`--verify-live` 盲区文案清理，及 Crossref `updated-by` + OpenAlex `is_retracted` 双重撤稿检出 | P0 | 已实现并测试 | `packages/cli/src/pdf-reader.ts`, `packages/cli/src/fs-loader.ts`, `packages/cli/src/index.ts`, `packages/core/src/live-verifier.ts`, `tests/rwbv11-rectification.test.ts` |
- **判定依据**：V04-D01 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/cli/src/pdf-reader.ts；packages/cli/src/fs-loader.ts；packages/cli/src/index.ts；packages/core/src/live-verifier.ts；tests/rwbv11-rectification.test.ts

### [已实证 · INFO] 规格已映射实证（V04-D02）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 53 行（锚点 `anc_1qb5yry`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-D02` | `PASS` 诚实化护栏（`rule:coverage-insufficiency-guard` 防零核实依据静默通过）与文档用途/不支持领域识别（`legal_dispute` 法律争议文书免学术外链误报并明示不替代律师判断） | P0 | 已实现并测试 | `packages/core/src/genre.ts`, `packages/core/src/deterministic-engine.ts`, `packages/core/src/types.ts`, `tests/rwbv11-rectification.test.ts` |
- **判定依据**：V04-D02 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/genre.ts；packages/core/src/deterministic-engine.ts；packages/core/src/types.ts；tests/rwbv11-rectification.test.ts

### [已实证 · INFO] 规格已映射实证（V04-D03）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 54 行（锚点 `anc_1o58sqs`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-D03` | 扩展财务与明细算术硬验算（横向行合计、表内与正文利润减法平衡、显式毛利率/净利率/增长率公式复算、列表与行内加总）及文内基数一致/证据目录闭环 | P0 | 已实现并测试 | `packages/core/src/forensic-checks.ts`, `packages/core/src/deterministic-engine.ts`, `tests/rwbv11-rectification.test.ts` |
- **判定依据**：V04-D03 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/forensic-checks.ts；packages/core/src/deterministic-engine.ts；tests/rwbv11-rectification.test.ts

### [已实证 · INFO] 规格已映射实证（V04-D04）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 55 行（锚点 `anc_0vn09rx`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-D04` | 修复 `p < 0.01` 统计显著性缺样本量逻辑反置缺陷；精准收窄修辞豁免防止新闻/营销无源断言与绝对化漏网；将泛化背书（“研究表明”）回调为 `high`（`NEEDS_HUMAN`）避免过严 `FAIL` | P0 | 已实现并测试 | `packages/core/src/deterministic-engine.ts`, `packages/core/src/genre.ts`, `packages/core/src/profiles.ts`, `profiles/academic-homework.json`, `profiles/research-dossier.json`, `tests/rwbv11-rectification.test.ts` |
- **判定依据**：V04-D04 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/deterministic-engine.ts；packages/core/src/genre.ts；packages/core/src/profiles.ts；profiles/academic-homework.json；profiles/research-dossier.json；tests/rwbv11-rectification.test.ts

### [已实证 · INFO] 规格已映射实证（V04-D05）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 56 行（锚点 `anc_15ynpej`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-D05` | 通用跨文件一致性升级（按匹配列头比对共享表格数值/状态差异、跨文件同名核心指标与完工状态矛盾检测）及开放 `.docx`/`.pdf` 示例夹具 | P1 | 已实现并测试 | `packages/core/src/forensic-checks.ts`, `packages/core/src/deterministic-engine.ts`, `examples/sample-office-formats/q4-demo-brief.docx`, `examples/sample-office-formats/paper-demo-snippet.pdf`, `tests/rwbv11-rectification.test.ts` |
- **判定依据**：V04-D05 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/forensic-checks.ts；packages/core/src/deterministic-engine.ts；tests/rwbv11-rectification.test.ts

### [已实证 · INFO] 规格已映射实证（V04-E01）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 64 行（锚点 `anc_03lom46`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-E01` | **整改包 A（统计与脚注关联）**：解析 `.docx` `word/footnotes.xml` / `endnotes.xml` 与 Markdown 脚注/表注/尾注/附录，表头不进入断言流，区分已绑定披露、他组/多样本量待确认与全文缺失（`A-STAT-01..06`, `R07`, `A03`） | P0 | 已实现并测试 | `packages/core/src/office-formats.ts`, `packages/core/src/parser.ts`, `packages/core/src/statistical-checks.ts`, `packages/core/src/deterministic-engine.ts`, `tests/rwbv11-rect02.test.ts` |
- **判定依据**：V04-E01 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/office-formats.ts；packages/core/src/parser.ts；packages/core/src/statistical-checks.ts；packages/core/src/deterministic-engine.ts；tests/rwbv11-rect02.test.ts

### [已实证 · INFO] 规格已映射实证（V04-E02）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 65 行（锚点 `anc_1jue0a1`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-E02` | **整改包 B（撤稿 DOI 端到端闭环与三态机）**：平衡括号 DOI 提取与畸形 DOI 识别、DOI 优先配额、Crossref + OpenAlex 独立双源并发、强制 State A/B/C 三态机（失败/超时/代理拦截/字段缺失/双源冲突/离线均严禁折叠为 `PASS`）（`B-DOI-01..07`, `A04`, `R06`） | P0 | 已实现并测试 | `packages/core/src/source-provenance.ts`, `packages/core/src/live-verifier.ts`, `packages/core/src/deterministic-engine.ts`, `packages/core/src/types.ts`, `tests/rwbv11-rect02.test.ts` |
- **判定依据**：V04-E02 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/source-provenance.ts；packages/core/src/live-verifier.ts；packages/core/src/deterministic-engine.ts；packages/core/src/types.ts；tests/rwbv11-rect02.test.ts

### [已实证 · INFO] 规格已映射实证（V04-E03）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 66 行（锚点 `anc_0fjzibb`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-E03` | **整改包 C（C1/C2/C3 确定性财务计算引擎）**：行名单位/序号清洗、多列/列表/跨句聚合、单位统一换算与不兼容拒绝、列序无关横向合计、显式错误公式与表文毛利率对比、期间/税制/精度/缺依据口径守卫及 9 字段定位输出（`C-FIN-01..09`, `F02`, `F04`, `R01`, `R02`） | P0 | 已实现并测试 | `packages/core/src/financial-forensics.ts`, `packages/core/src/deterministic-engine.ts`, `packages/core/src/profiles.ts`, `tests/rwbv11-rect02.test.ts` |
- **判定依据**：V04-E03 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/financial-forensics.ts；packages/core/src/deterministic-engine.ts；packages/core/src/profiles.ts；tests/rwbv11-rect02.test.ts

### [已实证 · INFO] 规格已映射实证（V04-E04）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 67 行（锚点 `anc_0dyknlp`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-E04` | **整改包 D（统一事实元组跨文件一致性引擎）**：表↔表、正文↔正文、表↔正文及同义指标跨文件抽取，期间/税制/版本/事件与披露日/同名不同定义等价前置门控、对象状态与显式跨文件引用冲突定位及 8 字段输出（`D-CROSS-01..09`, `M01..M04`, `R03`） | P0 | 已实现并测试 | `packages/core/src/cross-doc-engine.ts`, `packages/core/src/deterministic-engine.ts`, `tests/rwbv11-rect02.test.ts` |
- **判定依据**：V04-E04 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/cross-doc-engine.ts；packages/core/src/deterministic-engine.ts；tests/rwbv11-rect02.test.ts

### [已实证 · INFO] 规格已映射实证（V04-E05）
- **位置**：`docs/TRACEABILITY-AND-TESTS.md` 第 68 行（锚点 `anc_04ok4fy`）｜ **来源**：`deterministic`
- **原文摘录**：> | `V04-E05` | **整改包 E（表文数据错配与新闻表达边界）**：文内表↔文数据错配诊断（对象/年份/单位/相似指标/排序结论反转）、新闻体句级纯修辞分离与具名机构/专家防误报，修复 `fileRefRegex` 误将 `.html` 网址报为缺失本地文件（`AI04`, `R04`, `N02`, `N04`） | P1 | 已实现并测试 | `packages/core/src/data-mismatch.ts`, `packages/core/src/genre.ts`, `packages/core/src/parser.ts`, `packages/core/src/deterministic-engine.ts`, `tests/rwbv11-rect02.test.ts` |
- **判定依据**：V04-E05 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/data-mismatch.ts；packages/core/src/genre.ts；packages/core/src/parser.ts；packages/core/src/deterministic-engine.ts；tests/rwbv11-rect02.test.ts

### [已实证 · INFO] 规格已映射实证（SPEC-01）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 9 行（锚点 `anc_1ox7aeu`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-01` | 核心标注 | 支持对 Markdown、纯文本、HTML 网页、CSV 表格与图片生成带稳定锚点指纹（W3C 风格上下文哈希 + 行号）的实时标注与索引。 | `packages/core/src/parser.ts` |
- **判定依据**：SPEC-01 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/parser.ts

### [已实证 · INFO] 规格已映射实证（SPEC-02）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 10 行（锚点 `anc_1gjlzw8`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-02` | 五类标注与三态裁决 | 严格输出五类标注（`verified` / `unverified` / `conflict` / `inference` / `unknown`）与三态总评（`PASS` / `NEEDS_HUMAN` / `FAIL`），严禁输出百分制综合分数。 | `packages/core/src/types.ts`, `packages/core/src/deterministic-engine.ts` |
- **判定依据**：SPEC-02 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/types.ts；packages/core/src/deterministic-engine.ts

### [已实证 · INFO] 规格已映射实证（SPEC-03）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 11 行（锚点 `anc_1trs9lo`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-03` | 离线确定性取证 | 零 API Key 即可离线运行：抽取年代/数字/引文裸奔断言、检测绝对化夸大词与读心臆断、检测文内数值/年份自洽冲突、检测悬空外部引用。 | `packages/core/src/deterministic-engine.ts` |
- **判定依据**：SPEC-03 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/deterministic-engine.ts

### [已实证 · INFO] 规格已映射实证（SPEC-04）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 12 行（锚点 `anc_1n6cdm9`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-04` | 图片二进制取证 | 纯 TypeScript 解析 PNG（`tEXt`/`iTXt`/`zTXt` 的 SD/ComfyUI/NovelAI 参数块）、JPEG（EXIF 相机标签 / XMP / C2PA）与 WebP 元数据，诚实区分实证元数据与元数据缺失。 | `packages/core/src/image-forensics.ts` |
- **判定依据**：SPEC-04 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/image-forensics.ts

### [已实证 · INFO] 规格已映射实证（SPEC-05）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 13 行（锚点 `anc_0snbyeh`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-05` | 自适配与规则定制 | 内置 6 套项目审查模板（文章、学术作业、工作汇报、AIGC 创作、软件交付、自定义），自动侦测推荐，支持用户自由开关与新增自定义规则。 | `packages/core/src/profiles.ts`, `profiles/` |
- **判定依据**：SPEC-05 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/profiles.ts；profiles/

### [已实证 · INFO] 规格已映射实证（SPEC-06）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 14 行（锚点 `anc_0p3c2gf`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-06` | 双版本可选模式 | 同一工作台与 CLI 支持 `lite`（轻量初始版）与 `full`（满载专业版）自由切换；Full 模式提供权威层级基准红线回扫、跨文档资产 ID/表格核对与多角色视角。 | `packages/core/src/deterministic-engine.ts`, `packages/web/src/app.ts` |
- **判定依据**：SPEC-06 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/deterministic-engine.ts；packages/web/src/app.ts

### [已实证 · INFO] 规格已映射实证（SPEC-07）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 15 行（锚点 `anc_1ouiet9`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-07` | 下一步行动闭环 | 用户点击任意标注展开详情后，可触发「开展下一步考据」（离线生成权威检索包 / BYOK 深度核查）或「安全改写」（语态降级 / 补全限定 / 对齐基准的 Diff 预览）。 | `packages/core/src/actions.ts`, `packages/core/src/byok-client.ts` |
- **判定依据**：SPEC-07 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/actions.ts；packages/core/src/byok-client.ts

### [已实证 · INFO] 规格已映射实证（SPEC-08）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 16 行（锚点 `anc_1tg8hw2`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-08` | BYOK 模型无关与防幻觉 | 支持用户自带 OpenAI 兼容 / Gemini / Anthropic / Ollama API；所有 AI 语义发现必须通过原文精确子串校验，找不到原文定位的质疑一律丢弃；API Key 严禁写入项目账本或 Git。 | `packages/core/src/byok-client.ts` |
- **判定依据**：SPEC-08 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/byok-client.ts

### [已实证 · INFO] 规格已映射实证（SPEC-09）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 17 行（锚点 `anc_12ewysr`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-09` | 非破坏性外骨骼补丁 | 绝不自动覆盖原文件；支持挂载 4 类独立补丁（`note` / `evidence` / `risk` / `fix`），生成开放格式 `.verimark/` 配件包（`report.json`、`audit-report.md`、`patches/`、`effective-overrides.md`、`human-signoff.md`、离线 `report.html`）。 | `packages/core/src/exoskeleton.ts` |
- **判定依据**：SPEC-09 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/exoskeleton.ts

### [已实证 · INFO] 规格已映射实证（SPEC-10）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 18 行（锚点 `anc_0eux3et`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-10` | 交互式 Web 工作台 | 提供本地 Web 工作室，包含概览图表、文档风险热力条、4 种批注视觉模式切换（下划线 / 高亮徽章 / 边栏点 / 图片坐标针脚）、可展开证据与改写面板及外骨骼导出。 | `packages/web/` |
- **判定依据**：SPEC-10 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/web/

### [已实证 · INFO] 规格已映射实证（SPEC-11）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 19 行（锚点 `anc_1g6j2hc`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-11` | Chrome 插件原型 | 提供可加载的 Manifest V3 浏览器插件原型，利用 Shadow DOM 对当前网页正文与图片注入实时标注和浮动索引抽屉。 | `packages/extension/` |
- **判定依据**：SPEC-11 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/extension/

### [已实证 · INFO] 规格已映射实证（SPEC-12）
- **位置**：`docs/archive/SPEC-v0.1.md` 第 20 行（锚点 `anc_05t5rmt`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-12` | 自身交付自检 | 提供 `verimark self-check` 命令，将本仓库 `README.md` 对照 `docs/archive/SPEC-v0.1.md`、`docs/PRINCIPLES.md` 与源码/测试执行完整交付检查，产出公开 `.verimark/` 配件包。 | `packages/cli/src/index.ts`, `.verimark/` |
- **判定依据**：SPEC-12 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/cli/src/index.ts；.verimark/

### [已实证 · INFO] 规格已映射实证（SPEC-13）
- **位置**：`docs/archive/SPEC-v0.2.md` 第 9 行（锚点 `anc_1a2wgj8`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-13` | 文体识别与艺术性豁免 | 自动识别文档文体（硬事实/学术/评论/文学创作/技术规格）与句子话语模态（事实断言/观点论证/文学修辞），在文学与评论体裁中豁免修辞夸张与叙事心理描写，仅对可证伪事实宣称施加硬验真。 | `packages/core/src/genre.ts` |
- **判定依据**：SPEC-13 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/genre.ts

### [已实证 · INFO] 规格已映射实证（SPEC-14）
- **位置**：`docs/archive/SPEC-v0.2.md` 第 10 行（锚点 `anc_12ss5gx`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-14` | 信源层级与反回声室 | 评估网页/文档信源的可追溯层级（`S0` 一手原典至 `S4` 失效/悬空/伪造），检测匿名转述与二手回声室风险；未联网实查的链接与脚注不得冒充“已实证”，须如实标注为“已附出处·待核验”。 | `packages/core/src/source-provenance.ts` |
- **判定依据**：SPEC-14 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/source-provenance.ts

### [已实证 · INFO] 规格已映射实证（SPEC-15）
- **位置**：`docs/archive/SPEC-v0.2.md` 第 11 行（锚点 `anc_01q4eyu`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-15` | 四大真实场景深度规则 | 针对网页文章、教授审学生作业（引文闭环 + AI 模板套话 vs 自主思考锚点 + 口试追问）、科研员反回声室资料（新增 `research-dossier` 模板 + 统计口径/样本量缺口检测）、高管汇报（表格/文本算术求和与缺分母增长率陷阱检测 + Top 3 灵魂拷问）提供差异化规则与精炼眉批。 | `packages/core/src/deterministic-engine.ts`, `packages/core/src/scholar-notes.ts`, `profiles/research-dossier.json` |
- **判定依据**：SPEC-15 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/deterministic-engine.ts；packages/core/src/scholar-notes.ts；profiles/research-dossier.json

### [已实证 · INFO] 规格已映射实证（SPEC-16）
- **位置**：`docs/archive/SPEC-v0.2.md` 第 12 行（锚点 `anc_0qh1e1q`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-16` | L2 免费公开库联网验真 | 默认离线秒出初审，提供可选开启的 L2 联网验真器（零 API Key）：调用 Crossref / OpenAlex / arXiv 核验学术 DOI 与论文真实性，执行 SSRF 安全的 URL 存活与页面作者/出处元信息探测。 | `packages/core/src/live-verifier.ts` |
- **判定依据**：SPEC-16 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/live-verifier.ts

### [已实证 · INFO] 规格已映射实证（SPEC-17）
- **位置**：`docs/archive/SPEC-v0.2.md` 第 13 行（锚点 `anc_1damhdl`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-17` | `.docx` / `.pdf` 解析与原生批注版导出 | 支持读取 Word（`.docx`）与 PDF（`.pdf`）原文，并可非破坏性另存为带 Word 原生右侧批注（`word/comments.xml`）的 `*.verimark-annotated.docx` 与带原生 PDF 批注便签/摘要页的 `*.verimark-annotated.pdf`。 | `packages/core/src/office-formats.ts`, `packages/cli/src/pdf-reader.ts` |
- **判定依据**：SPEC-17 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/office-formats.ts；packages/cli/src/pdf-reader.ts

### [已实证 · INFO] 规格已映射实证（SPEC-18）
- **位置**：`docs/archive/SPEC-v0.2.md` 第 14 行（锚点 `anc_18ml2ez`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-18` | 眉批手记式外挂 UX | Web 工作台与 Chrome MV3 插件同步升级为“30 秒审校总览 + 双栏原文/侧边精炼眉批 + 关键追问清单 + 一键另存离线/原生批注版”。 | `packages/web/src/app.ts`, `packages/extension/src/content.ts` |
- **判定依据**：SPEC-18 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/web/src/app.ts；packages/extension/src/content.ts

### [已实证 · INFO] 规格已映射实证（SPEC-19）
- **位置**：`docs/archive/SPEC-v0.2.md` 第 15 行（锚点 `anc_0y01j99`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-19` | GitHub Action 自动外骨骼巡检 | 提供可复用 Composite Action 与仓库巡检 Workflow，在 Push/PR 自动执行 `verimark inspect` / `self-check`，输出三态裁决与审校眉批到 Job Summary / PR 评论并归档 `.verimark/`。 | `action.yml`, `.github/workflows/verimark-audit.yml` |
- **判定依据**：SPEC-19 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：action.yml；.github/workflows/verimark-audit.yml

### [已实证 · INFO] 规格已映射实证（SPEC-20）
- **位置**：`docs/archive/SPEC-v0.3.md` 第 9 行（锚点 `anc_0hebtg1`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-20` | 撤稿论文拦截（Retraction Check） | L2 联网验真器在查询 OpenAlex 与 Crossref 时自动检测论文撤稿状态（`is_retracted` / `update-to: retraction`），将误引已撤稿论文标记为 `S4` 阻断级冲突。 | `packages/core/src/live-verifier.ts` |
- **判定依据**：SPEC-20 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/live-verifier.ts

### [已实证 · INFO] 规格已映射实证（SPEC-21）
- **位置**：`docs/archive/SPEC-v0.3.md` 第 10 行（锚点 `anc_0jh7okr`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-21` | 原子事实接地密度与法证占比校验 | 借鉴 FActScore 原子断言思路输出可核验断言的「出处覆盖拓扑」（零伪造百分制总分），并新增表格占比列之和偏离 `100%` 的法证算术硬校验。 | `packages/core/src/deterministic-engine.ts`, `packages/core/src/scholar-notes.ts` |
- **判定依据**：SPEC-21 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/deterministic-engine.ts；packages/core/src/scholar-notes.ts

### [已实证 · INFO] 规格已映射实证（SPEC-22）
- **位置**：`docs/archive/SPEC-v0.3.md` 第 11 行（锚点 `anc_0d95dml`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-22` | IPTC DigitalSourceType 与 C2PA 深化取证 | 在二进制图片取证引擎中解析 IPTC `DigitalSourceType`（`trainedAlgorithmicMedia` / `digitalCapture`）与 C2PA JUMBF 声明签发方字段。 | `packages/core/src/image-forensics.ts` |
- **判定依据**：SPEC-22 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/image-forensics.ts

### [已实证 · INFO] 规格已映射实证（SPEC-23）
- **位置**：`docs/archive/SPEC-v0.3.md` 第 12 行（锚点 `anc_17ftspq`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-23` | SIFT 考据工作流与 W3C 锚点标准 | 将每条标注的「下一步考据」按 SIFT 方法论（核查信源 / 寻找交叉覆盖 / 回溯一手原典）结构化输出，并在锚点数据中输出标准 W3C `TextQuoteSelector`。 | `packages/core/src/actions.ts`, `packages/core/src/parser.ts` |
- **判定依据**：SPEC-23 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/core/src/actions.ts；packages/core/src/parser.ts

### [已实证 · INFO] 规格已映射实证（SPEC-24）
- **位置**：`docs/archive/SPEC-v0.3.md` 第 13 行（锚点 `anc_1gnzh6f`）｜ **来源**：`deterministic`
- **原文摘录**：> | `SPEC-24` | 审校手稿美学与信息初步可视化 | 升级 Web 工作台与 Chrome 外挂为「大师审校红笔手稿（Master Proof-Sheet）」视觉语言：默认收起冗余表单实现轻量首屏、手绘感朱砂红/靛青批注分层与原件清晰区隔，并提供全篇风险拓扑脉搏带（Document Horizon Strip）与 `S0–S4` 信源金字塔 SVG 可视化。 | `packages/web/src/app.ts`, `packages/web/src/styles.css`, `packages/extension/src/content.ts` |
- **判定依据**：SPEC-24 对应的全部实现载体均已在当前仓库中定位核验。
- **关联证据**：packages/web/src/app.ts；packages/web/src/styles；packages/extension/src/content.ts

## 四、审查覆盖范围与盲区自检（强制声明）

### 本次已覆盖
- 本地自动核算与规则检查：文体与用途识别（硬事实 / 数据报表体裁 · 新闻报道 / 公共资讯体裁）、来源可靠度初评、引文与证据编号闭环、脚注/表注统计样本量关联、表格/利润/毛利率公式验算与表文数据绑定核对（共覆盖 7 份文本文档）
- 跨文件口径一致性比对（覆盖 7 份文本文档的实体-指标-期间-口径-状态与显式引用核对）
- 权威基准红线回扫与多文件口径一致性对照

### 本次未覆盖 / 能力边界
- 尚未执行免费公开库联网查证：文内文献/DOI/网页链接仅完成离线结构与来源初评，点击「联网查证来源」即可免配置核查公开学术库（Crossref + OpenAlex 双源撤稿检测）与链接存活。
- 未连接可选 AI 辅助模型：未执行深层语义交叉推理与隐性语境压力测试（可在右上角「AI 辅助设置」按需开启）。
