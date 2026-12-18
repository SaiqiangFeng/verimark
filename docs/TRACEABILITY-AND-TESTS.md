# 需求追踪表与质量验证规范（Traceability & Tests）

| 文档编号 | 版本 | 更新日期 | 状态 | 权威层级 |
|---|---|---|---|---|
| `DOC-05` | `v0.4.2` | 2026-12-18 | 生效中 | L5 · 验收与回归基准 |

本文件是 VeriMark 的权威需求追踪与测试规范，由 `verimark self-check` 实时扫描核验实现文件映射。状态仅依据实际代码与已执行测试结果填写，严禁提前勾选未验证项。

---

## 一、V0.4 阶段 A（P0 安全、证据治理与回归地基）追踪表

| 需求编号 | 需求目标 | 优先级 | 当前状态 | 预期实现与测试载体 |
|---|---|---|---|---|
| `V04-A01` | 防 SSRF 逐跳手动重定向、DNS 实解 IPv4/IPv6/特殊进制拦截、响应体积限制、BYOK 端点校验与密钥脱敏、DOCX 防压缩炸弹与路径穿越 | P0 | 已实现并测试 | `packages/core/src/security.ts`, `packages/cli/src/net-security.ts`, `packages/core/src/live-verifier.ts`, `packages/core/src/byok-client.ts`, `packages/core/src/office-formats.ts`, `packages/cli/src/server.ts`, `tests/security-and-governance.test.ts` |
| `V04-A02` | 统一证据与来源核验状态（`cited_unverified` / `source_exists` / `source_supports` / `source_conflicts` / `source_retracted_or_invalid` / `unreachable`），拆分 `citedUnverifiedClaims` 防止未核外链充当已证实 | P0 | 已实现并测试 | `packages/core/src/types.ts`, `packages/core/src/deterministic-engine.ts`, `packages/core/src/live-verifier.ts`, `packages/core/src/scholar-notes.ts`, `packages/core/src/source-provenance.ts`, `tests/security-and-governance.test.ts` |
| `V04-A03` | 抽离单一权威三态裁决引擎并厘清 `PASS` 非全面真实性认证语义，消除多模块重复判定逻辑 | P0 | 已实现并测试 | `packages/core/src/verdict.ts`, `packages/core/src/deterministic-engine.ts`, `packages/core/src/live-verifier.ts`, `packages/core/src/byok-client.ts`, `tests/security-and-governance.test.ts` |
| `V04-A04` | 显式区分 C2PA 核验深度（`none` / `metadata_declared_only` / `jumbf_box_detected_unverified`），杜绝将元数据读取表述为密码学验签 | P0 | 已实现并测试 | `packages/core/src/image-forensics.ts`, `packages/core/src/deterministic-engine.ts`, `tests/security-and-governance.test.ts` |
| `V04-A05` | 全量同步 7 套 `profiles/*.json` 与 `packages/core/src/profiles.ts`，消除规则描述与诚实度原则的语义漂移 | P0 | 已实现并测试 | `packages/core/src/profiles.ts`, `profiles/academic-homework.json`, `profiles/article-essay.json`, `profiles/executive-report.json`, `profiles/research-dossier.json`, `tests/security-and-governance.test.ts` |
| `V04-A06` | 整理 7 份精简高密度权威文档、归档历史 `SPEC-v0.1..v0.3` 并接入 `self-check` 需求追踪校验 | P0 | 已实现并测试 | `docs/README.md`, `docs/CHARTER-AND-PRD.md`, `docs/EVIDENCE-AND-RULES.md`, `docs/ARCHITECTURE-AND-SECURITY.md`, `docs/DESIGN-AND-VIZ.md`, `docs/TRACEABILITY-AND-TESTS.md`, `docs/CHANGELOG-AND-LIMITATIONS.md`, `docs/archive/SPEC-v0.1.md` |
| `V04-A07` | 建立安全对抗与治理回归测试套件及未来真实世界盲测评估数据结构预留 | P0 | 已实现并测试 | `tests/core.test.ts`, `tests/security-and-governance.test.ts` |

---

## 二、V0.4 阶段 B（产品定位收敛、六大任务组合与人话交互）追踪表

| 需求编号 | 需求目标 | 优先级 | 当前状态 | 预期实现与测试载体 |
|---|---|---|---|---|
| `V04-B01` | 6 项正交用户任务组合（核对事实 / 核对数据 / 核对来源 / 检查前后一致 / 发现潜在风险 / 检查交付完整），7 套 Profile 降级为快捷场景预设并保持既有 CLI/API 向后兼容 | P1 | 已实现并测试 | `packages/core/src/tasks.ts`, `packages/core/src/deterministic-engine.ts`, `packages/cli/src/server.ts`, `packages/cli/src/index.ts`, `tests/stage-b-workflow.test.ts` |
| `V04-B02` | 单篇速审（`quick_review`）与项目审计（`project_audit`）独立工作流边界、单篇完整不残缺及多文件温和无损升级引导 | P1 | 已实现并测试 | `packages/core/src/types.ts`, `packages/core/src/deterministic-engine.ts`, `packages/web/src/app.ts`, `tests/stage-b-workflow.test.ts` |
| `V04-B03` | 审阅行动闭环清单（待处理 / 人工已核实 / 已挂补丁 / 已接受风险 `accepted_risk`），与权威裁决引擎和签核单联动更新 | P1 | 已实现并测试 | `packages/core/src/verdict.ts`, `packages/core/src/exoskeleton.ts`, `packages/web/src/app.ts`, `tests/stage-b-workflow.test.ts` |
| `V04-B04` | 多文件口径与基准差异对照视图（自动比对跨文件表格指标、资产编号与基准红线，支持点击跳转原文） | P1 | 已实现并测试 | `packages/core/src/comparison.ts`, `packages/core/src/deterministic-engine.ts`, `packages/web/src/app.ts`, `tests/stage-b-workflow.test.ts` |
| `V04-B05` | 中学生可读默认中文界面（Web Studio + Chrome MV3 扩展同步）、四问题证据卡、仅附出处待核验分段展示与可折叠「查看技术核验明细」 | P1 | 已实现并测试 | `packages/web/src/app.ts`, `packages/web/src/styles.css`, `packages/extension/src/content.ts`, `packages/extension/popup.html`, `tests/stage-b-workflow.test.ts` |

---

## 三、V0.4 阶段 C（可选概率分流与确定性决策引擎）追踪表

| 需求编号 | 需求目标 | 优先级 | 当前状态 | 预期实现与测试载体 |
|---|---|---|---|---|
| `V04-C01` | 横向纯代码确定性决策核：风险 × 置信度 × 证据充分性三轴矩阵、确定性红线绝对支配、OOD `other` 防误放行与全 `[0, 1]` 严格 Schema 校验 | P1 | 已实现并测试 | `packages/core/src/decision-engine.ts`, `packages/core/src/types.ts`, `packages/core/src/deterministic-engine.ts`, `tests/decision-engine.test.ts` |
| `V04-C02` | 可插拔 `gemini-decision-2` REST 适配器（`/v1beta/decisions`、`x-goog-api-key`、零输出 Token、分批重试与 429 退避、防 SSRF 与脱敏）及智能 PDF `PAGE_TEXT` / `PAGE_IMAGE` Token 策略 | P1 | 已实现并测试 | `packages/core/src/gemini-decision-adapter.ts`, `packages/cli/src/index.ts`, `packages/cli/src/server.ts`, `packages/web/src/app.ts`, `tests/decision-engine.test.ts` |
| `V04-C03` | 概率校准与选择性风险评估工具链（Brier Score、Log Loss、ECE、Reliability Diagram 分桶、Selective Risk/Coverage 曲线与模型迁移对比） | P1 | 已实现并测试 | `packages/core/src/calibration.ts`, `docs/DECISION-ENGINE.md`, `tests/decision-engine.test.ts` |
| `V04-C04` | 按需 L4 智能升级路由（仅对高风险/低置信升级断言聚焦送审，零升级断言时跳过高成本深度生成调用） | P1 | 已实现并测试 | `packages/core/src/byok-client.ts`, `packages/cli/src/server.ts`, `tests/decision-engine.test.ts` |

---

## 四、V0.4.1（RWBV-1.1 诊断整改与能力边界诚实化）追踪表

| 需求编号 | 需求目标 | 优先级 | 当前状态 | 预期实现与测试载体 |
|---|---|---|---|---|
| `V04-D01` | Node 20 PDF 兼容性垫片（`Promise.withResolvers` / `URL.parse`）、多文件目录单份解析失败容错隔离、`--verify-live` 盲区文案清理，及 Crossref `updated-by` + OpenAlex `is_retracted` 双重撤稿检出 | P0 | 已实现并测试 | `packages/cli/src/pdf-reader.ts`, `packages/cli/src/fs-loader.ts`, `packages/cli/src/index.ts`, `packages/core/src/live-verifier.ts`, `tests/rwbv11-rectification.test.ts` |
| `V04-D02` | `PASS` 诚实化护栏（`rule:coverage-insufficiency-guard` 防零核实依据静默通过）与文档用途/不支持领域识别（`legal_dispute` 法律争议文书免学术外链误报并明示不替代律师判断） | P0 | 已实现并测试 | `packages/core/src/genre.ts`, `packages/core/src/deterministic-engine.ts`, `packages/core/src/types.ts`, `tests/rwbv11-rectification.test.ts` |
| `V04-D03` | 扩展财务与明细算术硬验算（横向行合计、表内与正文利润减法平衡、显式毛利率/净利率/增长率公式复算、列表与行内加总）及文内基数一致/证据目录闭环 | P0 | 已实现并测试 | `packages/core/src/forensic-checks.ts`, `packages/core/src/deterministic-engine.ts`, `tests/rwbv11-rectification.test.ts` |
| `V04-D04` | 修复 `p < 0.01` 统计显著性缺样本量逻辑反置缺陷；精准收窄修辞豁免防止新闻/营销无源断言与绝对化漏网；将泛化背书（“研究表明”）回调为 `high`（`NEEDS_HUMAN`）避免过严 `FAIL` | P0 | 已实现并测试 | `packages/core/src/deterministic-engine.ts`, `packages/core/src/genre.ts`, `packages/core/src/profiles.ts`, `profiles/academic-homework.json`, `profiles/research-dossier.json`, `tests/rwbv11-rectification.test.ts` |
| `V04-D05` | 通用跨文件一致性升级（按匹配列头比对共享表格数值/状态差异、跨文件同名核心指标与完工状态矛盾检测）及开放 `.docx`/`.pdf` 示例夹具 | P1 | 已实现并测试 | `packages/core/src/forensic-checks.ts`, `packages/core/src/deterministic-engine.ts`, `examples/sample-office-formats/q4-demo-brief.docx`, `examples/sample-office-formats/paper-demo-snippet.pdf`, `tests/rwbv11-rectification.test.ts` |

---

## 五、V0.4.2（RWBV-1.1-RECT-02 第二轮定向整改：整改包 A–E）追踪表

| 需求编号 | 需求目标 | 优先级 | 当前状态 | 预期实现与测试载体 |
|---|---|---|---|---|
| `V04-E01` | **整改包 A（统计与脚注关联）**：解析 `.docx` `word/footnotes.xml` / `endnotes.xml` 与 Markdown 脚注/表注/尾注/附录，表头不进入断言流，区分已绑定披露、他组/多样本量待确认与全文缺失（`A-STAT-01..06`, `R07`, `A03`） | P0 | 已实现并测试 | `packages/core/src/office-formats.ts`, `packages/core/src/parser.ts`, `packages/core/src/statistical-checks.ts`, `packages/core/src/deterministic-engine.ts`, `tests/rwbv11-rect02.test.ts` |
| `V04-E02` | **整改包 B（撤稿 DOI 端到端闭环与三态机）**：平衡括号 DOI 提取与畸形 DOI 识别、DOI 优先配额、Crossref + OpenAlex 独立双源并发、强制 State A/B/C 三态机（失败/超时/代理拦截/字段缺失/双源冲突/离线均严禁折叠为 `PASS`）（`B-DOI-01..07`, `A04`, `R06`） | P0 | 已实现并测试 | `packages/core/src/source-provenance.ts`, `packages/core/src/live-verifier.ts`, `packages/core/src/deterministic-engine.ts`, `packages/core/src/types.ts`, `tests/rwbv11-rect02.test.ts` |
| `V04-E03` | **整改包 C（C1/C2/C3 确定性财务计算引擎）**：行名单位/序号清洗、多列/列表/跨句聚合、单位统一换算与不兼容拒绝、列序无关横向合计、显式错误公式与表文毛利率对比、期间/税制/精度/缺依据口径守卫及 9 字段定位输出（`C-FIN-01..09`, `F02`, `F04`, `R01`, `R02`） | P0 | 已实现并测试 | `packages/core/src/financial-forensics.ts`, `packages/core/src/deterministic-engine.ts`, `packages/core/src/profiles.ts`, `tests/rwbv11-rect02.test.ts` |
| `V04-E04` | **整改包 D（统一事实元组跨文件一致性引擎）**：表↔表、正文↔正文、表↔正文及同义指标跨文件抽取，期间/税制/版本/事件与披露日/同名不同定义等价前置门控、对象状态与显式跨文件引用冲突定位及 8 字段输出（`D-CROSS-01..09`, `M01..M04`, `R03`） | P0 | 已实现并测试 | `packages/core/src/cross-doc-engine.ts`, `packages/core/src/deterministic-engine.ts`, `tests/rwbv11-rect02.test.ts` |
| `V04-E05` | **整改包 E（表文数据错配与新闻表达边界）**：文内表↔文数据错配诊断（对象/年份/单位/相似指标/排序结论反转）、新闻体句级纯修辞分离与具名机构/专家防误报，修复 `fileRefRegex` 误将 `.html` 网址报为缺失本地文件（`AI04`, `R04`, `N02`, `N04`） | P1 | 已实现并测试 | `packages/core/src/data-mismatch.ts`, `packages/core/src/genre.ts`, `packages/core/src/parser.ts`, `packages/core/src/deterministic-engine.ts`, `tests/rwbv11-rect02.test.ts` |

> 历史需求 `SPEC-01` ~ `SPEC-24` 继续完整保留于 [archive/SPEC-v0.1.md](archive/SPEC-v0.1.md)、[archive/SPEC-v0.2.md](archive/SPEC-v0.2.md) 与 [archive/SPEC-v0.3.md](archive/SPEC-v0.3.md)，并由 `verimark self-check` 自动回归核验向后兼容。

---

## 六、V0.5 明确预留项（未实施，绝不提前宣称）

| 规划编号 | 目标 | 阶段 | 当前状态 |
|---|---|---|---|
| `PLAN-V05` | **VeriMark 真实世界盲测计划**（独立 36 份隐藏样本跨 6 领域盲评 + 问题级 5 维度评分与放行裁决） | V0.5 独立专项 | 尚未执行（待阶段 4/5 独立复核通过后启动） |

---

## 七、回归与质量门禁策略

1. **每次代码修改必须通过全量回归**：执行 `npm run build && npm test && npm run self-check`，不允许通过削弱既有测试断言来掩盖功能退化。
2. **规则与安全修改必须成对提供正反样本**：每项安全拦截或核验规则改动须同时具备正常放行用例（Positive）、反向防误伤用例（Negative）与边界用例（Boundary）。
3. **诚实区分 `self-check`、开发端自测与独立盲测**：`verimark self-check` 仅检验仓库文档、CLI 命令与源码路径一致性；开发端测试不可替代独立测试方在隐藏样本上的阶段 4/5/6 复核裁决。
