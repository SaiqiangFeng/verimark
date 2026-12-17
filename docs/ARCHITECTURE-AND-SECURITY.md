# 系统架构与安全机制（Architecture & Security）

| 文档编号 | 版本 | 更新日期 | 状态 | 权威层级 |
|---|---|---|---|---|
| `DOC-03` | `v0.4.0-stage-a` | 2026-12-17 | 生效中 | L3 · 架构与安全基准 |

---

## 一、四包分层架构

```text
@verimark/core (纯 TypeScript，零 Node 独占依赖，浏览器与 Node 通用)
  ├── security.ts              # 统一 SSRF 逐跳校验、IPv4/IPv6 内网拦截、BYOK 端点校验、密钥脱敏、DOCX 防炸弹解压
  ├── verdict.ts               # 唯一权威三态裁决与计数聚合引擎（避免多模块重复判定逻辑）
  ├── parser.ts                # 段落/句子/表格/W3C TextQuoteSelector 锚点抽取
  ├── genre.ts                 # 文体模态识别与修辞豁免判定
  ├── source-provenance.ts     # S0–S4 信源初评与参考文献闭环解析
  ├── deterministic-engine.ts  # L1 确定性核验（算术/占比/引文/基准红线/跨文件一致/代码自检）
  ├── live-verifier.ts         # L2 公开库联网核验（Crossref/OpenAlex 撤稿检查、arXiv、URL 探测）
  ├── image-forensics.ts       # PNG/JPEG/WebP 二进制元数据、IPTC DigitalSourceType 与 C2PA JUMBF 提取
  ├── byok-client.ts           # L4 可选模型语义审查、考据与改写（严格原文子串防幻觉校验）
  ├── office-formats.ts        # 原生 Word (.docx) 批注与 PDF 原生便签非破坏性导出
  └── exoskeleton.ts           # 开放外骨骼账本与离线交互 HTML/Markdown 渲染

@verimark/cli (Node.js 服务端与命令行)
  ├── net-security.ts          # Node DNS A/AAAA 实解适配层（向 safeFetchPublic 注入全记录 IP 校验）
  ├── pdf-reader.ts            # PDF 逐页文本与页码偏移解析
  ├── fs-loader.ts             # 本地文档/目录加载与外骨骼产物落盘
  ├── server.ts                # 本地 Studio HTTP/SSE 服务端（复用统一防 SSRF 抓取与 L2 核验）
  └── index.ts                 # inspect / studio / patch / self-check CLI 入口

@verimark/web                  # 浏览器交互工作台（Master Proof-Sheet + SVG 透视）
@verimark/extension            # Chrome Manifest V3 网页原地眉批浮层扩展
```

---

## 二、开放数据模型与审计追溯（W3C Web Annotation + 轻量 PROV-O）

1. **原文定位锚点**：每条标注携带 `TextAnchor`（文件、行号、字符偏移、前后文与标准 W3C `TextQuoteSelector`：`{ type: 'TextQuoteSelector', exact, prefix, suffix }`），保障跨版本与跨格式定位稳定。
2. **轻量 PROV-O 审计记录**：每条关键核验结果通过 `VerificationRecord` 记录：
   - `checkedAt`：核验时间（ISO 8601）；
   - `method`：核验方式（`deterministic_rule` / `public_registry` / `http_probe` / `binary_metadata` / `byok_llm` / `human_review`）；
   - `actor`：执行主体（如 `verimark:crossref`、`verimark:http-probe`）；
   - `state`：统一来源核验状态（`SourceVerificationState`）。

---

## 三、P0 安全机制（已在 V0.4 阶段 A 全面加固）

所有安全控制均收敛于 [`packages/core/src/security.ts`](../packages/core/src/security.ts) 与 [`packages/cli/src/net-security.ts`](../packages/cli/src/net-security.ts)，并由对抗单元测试覆盖：

### 1. 防 SSRF 网络请求保护（[`safeFetchPublic`](../packages/core/src/security.ts)）
- **协议与格式校验**：仅允许公网 `http:` / `https:`，禁止带认证凭据（`user:pass@`）、禁止单标签内网服务名（如 `http://redis/`）、禁止 `.local` / `.internal` / `.localhost` / `.home.arpa`。
- **完整 IPv4 / IPv6 / 特殊进制拦截（[`isPrivateOrReservedIp`](../packages/core/src/security.ts)）**：
  - 拦截全部非公网 IPv4 段（`0.0.0.0/8`、`10.0.0.0/8`、`100.64.0.0/10` CGNAT、`127.0.0.0/8`、`169.254.0.0/16` 云元数据、`172.16.0.0/12`、`192.168.0.0/16`、保留与组播段），同时解析十进制（`2130706433`）、十六进制（`0x7f000001`）、八进制（`0177.0.0.1`）与缩写形式（`127.1`）。
  - 拦截非公网 IPv6 段（`::`、`::1`、`fc00::/7` ULA、`fe80::/10` 链路本地、`ff00::/8` 组播、IPv4 映射 `::ffff:127.0.0.1` / `::ffff:7f00:1`、6to4 嵌私网地址）。
- **禁止自动跟随重定向**：强制使用 `redirect: 'manual'`，对每一跳 `301/302/303/307/308` 的 `Location` 重新执行 URL 与 DNS IP 校验，且限制最大跳数（默认 4 跳），彻底封堵“公网 302 跳内网”攻击。
- **DNS 解析后实 IP 复查**：Node CLI 与 Studio 服务端通过 `dns.lookup(..., { all: true })` 获取所有 A/AAAA 记录，任意解析结果落入内网即立即阻断（防 DNS Rebinding）。
- **响应体大小与超时熔断**：流式读取响应并强制执行字节上限（L2 核验 512 KB，网页抓取 2 MB）与请求超时。

### 2. BYOK 密钥与自定义端点保护（[`byok-client.ts`](../packages/core/src/byok-client.ts)）
- API Key 仅存于会话内存或临时环境变量，绝不写入 Git、审阅账本或导出报告。
- Gemini 接口改用 `x-goog-api-key` 请求头传递密钥，不再拼接到 URL Query 字符串。
- 所有自定义 `baseUrl` 必须通过 [`validateByokBaseUrl`](../packages/core/src/security.ts) 校验：仅 `ollama` 允许指向本地回环地址，其余远程模型接口禁止指向内网或保留地址；同时所有请求使用 `redirect: 'manual'`。
- 所有异常报错在抛出前经 [`redactSecrets`](../packages/core/src/security.ts) 脱敏，防止上游错误响应回显密钥。

### 3. 文件解析与非破坏性安全（[`safeUnzipDocx`](../packages/core/src/security.ts)）
- `.docx` 解压前强制校验压缩包体积上限（20 MB）、解压总大小上限（50 MB，防 ZIP 炸弹）、条目数上限（600）与路径穿越字符（`../`、绝对路径、空字节）。
- 导出原生批注版 `.docx` / `.pdf` / `.md` 始终另存独立副本，原文件只读零覆盖。
