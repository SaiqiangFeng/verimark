# 证据状态与规则治理规范（Evidence & Rules）

| 文档编号 | 版本 | 更新日期 | 状态 | 权威层级 |
|---|---|---|---|---|
| `DOC-02` | `v0.4.0-stage-a` | 2026-12-17 | 生效中 | L2 · 判断与信用标准 |

本规范是 VeriMark 判定结论的唯一权威标准。任何规则描述、前端文案、CLI 输出与导出模板不得与本规范冲突。

---

## 一、核心原则：区分「附出处」「来源存在」「支持原文」

离线看到一个链接、DOI 或脚注，只说明作者**形式上附了出处**，既不能证明该来源真实存在，更不能证明该来源的内容支持正文断言。因此 VeriMark 在底层数据模型（[`types.ts`](../packages/core/src/types.ts)）中强制引入独立的 **来源核验状态（`SourceVerificationState`）**：

| 状态代码 | 中文定义 | 触发条件与诚实边界 |
|---|---|---|
| `cited_unverified` | 已附出处，尚未核验 | 离线解析到外部 URL、DOI、arXiv 或参考文献，尚未执行联网核查；计入 `citedUnverifiedClaims`，绝不计入 `groundedClaims` |
| `source_exists` | 来源存在（待核支持关系） | L2 联网实查命中 Crossref / OpenAlex / arXiv，或外部网页返回 HTTP 200 且非软 404；**仅证明来源存在，不自动等价于内容支持原句** |
| `source_supports` | 来源支持原文 | 已完成本地文件/基准规格闭环映射，或经人工审阅明确点击“人工核实通过” |
| `source_partially_supports` | 来源部分支持 | 来源仅支持原句部分条件，存在范围或前提偏差（预留给人工与深度复核） |
| `source_conflicts` | 来源与原文存在冲突 | 基准红线反扫冲突、表格算术/占比偏离、或来源明确反驳原文 |
| `source_retracted_or_invalid` | 来源已撤稿或失效 | Crossref `update-to` / `is-retracted-by` 或 OpenAlex `is_retracted=true` 撤稿警报、DOI 404、或外部链接死链 |
| `unreachable` | 暂时无法获取 | 网络超时、DNS 失败、OpenAlex 未收录或触发防 SSRF 安全策略拦截；**严禁将“暂时查不到”直接判为伪造** |

---

## 二、五类内容标注与三态总体裁决

### 1. 五类内容标注（`ClaimStatus`）
- `verified`：已具备核验依据或本地闭环出处；若仅为离线外链则同步携带 `sourceState: 'cited_unverified'` 与 `citationVerified: false`。
- `unverified`：可证伪硬断言缺少出处、缺少增长率基数分母、或缺少科研样本量/时间窗口径。
- `conflict`：存在硬冲突（撤稿论文、404 假 DOI、悬空引文 `[n]`、表格加总不平、构成占比之和偏离 100%、违背基准红线或无边界绝对化断言）。
- `inference`：主观心理臆断、模板套话聚集提示或可疑推断语态（仅作透明信号，绝不输出伪 AI 占比）。
- `unknown`：图片元数据缺失、外部文件引用缺失或安全策略拦截导致的审查盲区。

### 2. 三态总体裁决（`OverallVerdict`，统一由 [`verdict.ts`](../packages/core/src/verdict.ts) 计算）
- **`PASS`**：在**本次已覆盖检查范围内**未发现阻断性冲突或未核高危项。**`PASS` 绝不代表全文获得绝对真实性认证**，仍必须附带本次未覆盖盲区声明。
- **`NEEDS_HUMAN`**：未触发硬阻断，但存在待核实断言、非阻断疑点、推断提示或来源盲区，需人工结合专业判断复核。
- **`FAIL`**：发现至少 1 项 `blocker` 级阻断硬伤（如已撤稿论文、404 假 DOI、悬空引文、表格算术硬错误或触碰 Tier 0 权威基准禁令），必须说明具体阻断依据。

---

## 三、文体模态与文学修辞豁免

[`genre.ts`](../packages/core/src/genre.ts) 按内容特征自动识别体裁并在「文学创作 / 观点评论」体裁下对**比喻、抒情、叙事心理描写**启用自动豁免（记入 `exemptedLiterarySentences`），仅对穿插其中的可证伪硬数据、具体年份与网传转述施加事实核验。

---

## 四、图片元数据与 C2PA 分级诚实标准

依据总纲第七章要求，[`image-forensics.ts`](../packages/core/src/image-forensics.ts) 通过 `c2paVerificationStage` 显式区分凭证核验深度，防止将“读到标签”夸大为“密码学证实”：

| `c2paVerificationStage` | 含义 | 当前支持状态 |
|---|---|---|
| `none` | 未检出 C2PA 声明或容器 | 已实现 |
| `metadata_declared_only` | 仅在 XMP 文本中读取到 C2PA / IPTC `DigitalSourceType` 声明 | 已实现（明确标注未验签） |
| `jumbf_box_detected_unverified` | 检测到 PNG `caBX` 或 JPEG `APP11` JUMBF 容器并提取 `claim_generator` | 已实现（明确标注未执行 CA 根链验签） |
| 密码学签名与可信根链验证 | 完整校验 COSE 签名、哈希完整性与受信任签发者列表 | **未实现**（列为已知限制，排期 V0.5+） |

---

## 五、七套同步预设与规则集

所有静态模板文件（`profiles/*.json`）均由 [`profiles.ts`](../packages/core/src/profiles.ts) 中的 `BUILTIN_PROFILES` 直接同步生成，并由自动化测试持续校验零语义漂移。
