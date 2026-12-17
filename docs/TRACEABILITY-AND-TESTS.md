# 需求追踪表与质量验证规范（Traceability & Tests）

| 文档编号 | 版本 | 更新日期 | 状态 | 权威层级 |
|---|---|---|---|---|
| `DOC-05` | `v0.4.0-stage-a` | 2026-12-17 | 生效中 | L5 · 验收与回归基准 |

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

> 历史需求 `SPEC-01` ~ `SPEC-24` 继续完整保留于 [archive/SPEC-v0.1.md](archive/SPEC-v0.1.md)、[archive/SPEC-v0.2.md](archive/SPEC-v0.2.md) 与 [archive/SPEC-v0.3.md](archive/SPEC-v0.3.md)，并由 `verimark self-check` 自动回归核验向后兼容。

---

## 二、V0.4 阶段 B 与 V0.5 待实施清单（明确未完成，不提前宣称）

| 规划编号 | 目标 | 阶段 | 当前状态 |
|---|---|---|---|
| `PLAN-B01` | Quick Review（单篇速审）与 Project Audit（项目审计）界面工作流分离与无损切换引导 | V0.4 阶段 B | 待实施 |
| `PLAN-B02` | 默认界面中学生可读中文转译与专家详情折叠区 | V0.4 阶段 B | 待实施 |
| `PLAN-B03` | 6 项可组合多维任务入口（Task + Document Type + Rule Pack）与现有 7 模板降级为快捷预设 | V0.4 阶段 B | 待实施 |
| `PLAN-B04` | 审阅行动闭环清单（待处理 / 已核实 / 已挂补丁 / 已接受风险）与多文件差异对比视图 | V0.4 阶段 B | 待实施 |
| `PLAN-V05` | **VeriMark 真实世界盲测计划**（独立真实论文/汇报/史料/技术方案/全生命周期材料包 + 准确率/召回率/漏检率盲评） | V0.5 独立专项 | 预留阶段 |

---

## 三、回归与质量门禁策略

1. **每次代码修改必须通过全量回归**：执行 `npm run build && npm test && npm run self-check`，不允许通过削弱既有测试断言来掩盖功能退化。
2. **规则与安全修改必须成对提供正反样本**：每项安全拦截或核验规则改动须同时具备正常放行用例（Positive）与对抗拦截用例（Adversarial）。
3. **诚实区分 `self-check` 与实战盲测**：`verimark self-check` 仅检验仓库文档、CLI 命令与源码路径的一致性，**绝不能替代未来 V0.5 的真实世界盲测评估**。
