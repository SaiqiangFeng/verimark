# 变更记录、已知限制与路线图（Changelog & Limitations）

| 文档编号 | 版本 | 更新日期 | 状态 | 权威层级 |
|---|---|---|---|---|
| `DOC-06` | `v0.4.0-stage-a` | 2026-12-17 | 生效中 | L6 · 变更与透明披露 |

---

## 一、版本变更记录（Changelog）

### `v0.4.0-stage-a`（2026-12-17 · P0 安全整改、证据状态统一与文档治理）
- **P0 网络与文件安全加固**：
  - 新增统一安全模块 [`packages/core/src/security.ts`](../packages/core/src/security.ts) 与 Node DNS 解析适配器 [`packages/cli/src/net-security.ts`](../packages/cli/src/net-security.ts)。
  - 修复 `live-verifier.ts` 与 `server.ts` 使用 `redirect: 'follow'` 可能被公网 302 跳转至内网/云元数据地址绕过 SSRF 校验的漏洞；改为 `redirect: 'manual'` 逐跳重检（含 DNS A/AAAA 实解 IP 检查、IPv4 特殊进制/IPv6 内网拦截、最大跳数与流式响应体积上限）。
  - 加固 `byok-client.ts`：Gemini API Key 改由 `x-goog-api-key` 请求头传输（不再暴露在 URL Query 中），校验自定义 `baseUrl`（仅 `ollama` 允许回环地址），并对错误响应执行密钥脱敏。
  - 加固 `office-formats.ts`：引入 `safeUnzipDocx` 限制压缩包大小、解压总字节数、条目数与路径穿越，防 ZIP 炸弹。
- **P0 证据与来源核验状态统一**：
  - 新增显式 `SourceVerificationState` 与轻量 PROV-O 风格 `VerificationRecord`，严格区分「已附出处待核验（`cited_unverified`）」「来源存在（`source_exists`）」「来源支持原文（`source_supports`）」「冲突 / 撤稿 / 不可达」。
  - `claimGrounding` 拆分 `groundedClaims` 与 `citedUnverifiedClaims`，防止离线未核验链接混入已实证计数。
  - 抽离唯一权威三态裁决函数至 [`packages/core/src/verdict.ts`](../packages/core/src/verdict.ts)，并在 `PASS` 摘要中明确说明其仅代表当前覆盖范围无阻断、非全面真实性认证。
  - `image-forensics.ts` 新增 `c2paVerificationStage`，显式区分仅读取元数据/容器声明与完整密码学验签。
  - 全量重新同步 7 套 `profiles/*.json`，消除旧版 `academic-homework.json` 中“将附链接标为已实证”的语义冲突。
- **项目文档体系收敛**：将零散堆叠的版本规格整理为 7 份高密度权威文档 + `docs/archive/` 归档，并接入 `self-check` 追踪校验。

### `v0.3.0`（2026-12-17）
- 上线 Master Proof-Sheet 红笔手稿界面、三套交互式 SVG 透视可视化（文档脉络热力带、S0–S4 信源金字塔、原子断言分布条）。
- 落地 Crossref/OpenAlex 论文撤稿检测、表格构成占比偏离 100% 验算、IPTC `DigitalSourceType` 与 C2PA `caBX` 提取、SIFT 考据标签与 W3C `TextQuoteSelector`。

### `v0.2.0`（2026-12-17）
- 落地文体模态自动分流与文学修辞豁免、S0–S4 信源评级、L2 免费公开库联网验真、原生 Word (`.docx`) / PDF 批注副本导出、Chrome MV3 网页眉批插件与可复用 GitHub Action。

### `v0.1.0`（2026-12-17）
- 初始版本：确定性离线核验引擎、图片二进制元数据提取、BYOK 锚点校验、非破坏性外骨骼补丁协议与仓库自检。

---

## 二、公开已知限制清单（Honest Limitations）

以下能力边界为当前真实状态，绝不对外夸大或隐藏：

1. **尚未完成独立真实世界盲测**：当前自动化测试覆盖单测、规则正反例与安全对抗，但尚未开展独立真实论文/汇报/全生命周期项目包的盲测评估（计划于 V0.5 专项推进）。
2. **L2 联网核验仅验证来源存在，不自动替代语义支撑审查**：Crossref / OpenAlex / arXiv / HTTP 200 命中仅说明文献或网页存在（`source_exists`），是否真正支持作者原句需人工阅读或辅以 L4 深度复核。
3. **C2PA 暂未执行密码学签名与可信 CA 根链验证**：当前仅提取 PNG `caBX` / JPEG `APP11` 容器及 XMP/IPTC 声明，存在伪造或剥离元数据可能。
4. **扫描版图片型 PDF 暂不支持 OCR**：当前 `pdfjs-dist` 仅解析文本层 PDF，纯扫描图片页无法抽取正文。
5. **浏览器静态模式限制**：纯前端模式受浏览器 CORS 限制，无法直接发起跨站网页抓取与 L2 公开库探测，需配合本地 `verimark studio` 服务或 CLI 使用。
6. **未做像素级视觉语义审图**：图片取证目前聚焦二进制元数据与人工坐标针脚，不判定画面构图、服饰或人脸细节一致性。

---

## 三、后续路线图

- **V0.4 阶段 B（待阶段 A 验收后启动）**：Quick Review / Project Audit 清晰边界、中学生可读默认界面语言、6 项多维任务组合架构、审阅行动闭环清单与多文件差异视图。
- **V0.5（独立专项）**：VeriMark 真实世界盲测计划（标准样本库、对抗陷阱库、人工独立裁决与准确率/召回率/漏检率实战报告）。
- **V0.5+（探索深化）**：W3C PROV-O 完整溯源导出、C2PA 密码学验签集成、本地 WASM OCR 与跨文档证据依赖图谱。
