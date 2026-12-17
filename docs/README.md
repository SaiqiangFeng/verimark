# VeriMark 项目文档总目录

| 文档编号 | 版本 | 更新日期 | 状态 | 权威层级 |
|---|---|---|---|---|
| `DOC-00` | `v0.4.0` | 2026-12-17 | 生效中 | L0 · 索引导航 |

本目录为 VeriMark 的统一工程与产品权威文档体系。为了防止文档膨胀与多版本冲突，仓库所有现行规范收敛为 **7 份高密度核心文档**，早期版本规格统一归档于 [archive/](archive/) 保留历史追溯。

---

## 一、核心文档清单与权威顺位

当不同文档出现口径差异时，严格按以下顺位裁决并同步修订：

| 顺位 | 文档编号 | 文件 | 职责与核心内容 |
|---:|---|---|---|
| 1 | `DOC-01` | [CHARTER-AND-PRD.md](CHARTER-AND-PRD.md) | 产品定位、用户价值、单篇速审 / 项目审计边界、六大任务组合架构与分阶段交付范围 |
| 2 | `DOC-02` | [EVIDENCE-AND-RULES.md](EVIDENCE-AND-RULES.md) | 证据与来源核验状态标准、三态裁决定义、C2PA 分级诚实标准与规则集说明 |
| 3 | `DOC-03` | [ARCHITECTURE-AND-SECURITY.md](ARCHITECTURE-AND-SECURITY.md) | 分层架构、开放数据结构（W3C Web Annotation / 轻量 PROV-O 字段）与 P0 安全机制 |
| 4 | `DOC-04` | [DESIGN-AND-VIZ.md](DESIGN-AND-VIZ.md) | Master Proof-Sheet 视觉语言、Token 规范、五套诚实可视化与默认界面人话转译表 |
| 5 | `DOC-05` | [TRACEABILITY-AND-TESTS.md](TRACEABILITY-AND-TESTS.md) | **权威需求→实现→测试追踪表**（直接接入 `verimark self-check`）、回归机制与 V0.5 盲测预留 |
| 6 | `DOC-06` | [CHANGELOG-AND-LIMITATIONS.md](CHANGELOG-AND-LIMITATIONS.md) | V0.1 → V0.4.0 变更记录、公开已知限制清单与后续路线图 |
| 7 | `DOC-07` | [DECISION-ENGINE.md](DECISION-ENGINE.md) | **可选概率分流与确定性决策架构附录**（三轴矩阵、`gemini-decision-2` 适配器、PDF Token 策略与概率校准规范） |

> 长期工程红线摘要仍保留独立兼容入口：[PRINCIPLES.md](PRINCIPLES.md)（与 `DOC-02` 保持一致）。

---

## 二、历史归档规格

早期迭代规格文件已完整迁入归档目录，继续由 `verimark self-check` 验证向后兼容，但不再作为新增需求的主定义入口：

- [archive/SPEC-v0.1.md](archive/SPEC-v0.1.md)（`SPEC-01` ~ `SPEC-12`：V0.1 初始离线引擎与外骨骼架构）
- [archive/SPEC-v0.2.md](archive/SPEC-v0.2.md)（`SPEC-13` ~ `SPEC-19`：四大审阅场景、L2 公开库、Word/PDF 原生批注与 GitHub Action）
- [archive/SPEC-v0.3.md](archive/SPEC-v0.3.md)（`SPEC-20` ~ `SPEC-24`：撤稿检测、占比总和验算、IPTC/C2PA、SIFT/W3C 与红笔手稿可视化）
