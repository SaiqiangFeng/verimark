# VeriMark

> **为文档、文章、作业、汇报、网页与图片提供实时真实性标注、可展开考据、安全改写与非破坏性外骨骼交付包。**
> 表面极简（**Lite 轻量初始版**），底层扎实（**Full 满载专业版**），默认零 API 离线可用，并支持模型无关的 BYOK 增强。

---

## 核心理念：诚实、克制、不强迫返工

AI 时代产出大增，但人很难逐句复核海量内容。`VeriMark` 围绕四条工程原则构建（完整原则见 [docs/PRINCIPLES.md](docs/PRINCIPLES.md)）：

1. **三态裁决，绝不输出伪精确百分制分**：只输出 `PASS` / `NEEDS_HUMAN` / `FAIL` 三态结论，以及五类透明分类（`已实证` / `缺出处待核` / `冲突高危` / `推断与观点` / `来源未明·盲区`）。
2. **有实证标实证，无实证老实标未明**：绝不对无过程日志的纯文本或已剥离元数据的图片编造虚假的“AI 生成占比”。
3. **非破坏性外骨骼，绝不静默改写原稿**：发现问题时，你可以展开看依据、触发下一步考据、预览安全语态改写 Diff，或者直接把疏漏挂载为独立的 `.verimark/` 外骨骼补丁包随项目交付。
4. **每次报告强制声明审查盲区**：明确列出「本次查了什么」以及「本次没有覆盖什么」。

---

## 双版本可选：Lite 初始版 vs Full 满载版

| 维度 | Lite 轻量初始版 | Full 满载专业版 |
|---|---|---|
| 典型对象 | 单篇文档、文章、作业、汇报、公开网页或单张图片 | 多文档项目目录（基准母本 + 交付物 + 表格 + 批量图片） |
| 自适应与定制 | 自动侦测推荐 6 套审查模板（[profiles/](profiles/)），自由开关规则与自定义红线 | 包含 Lite + 权威层级声明（Tier 0 基准 > 交付物 > 汇报稿） |
| 实时视觉批注 | 概览环图与分布条 + 风险热力条 + 3 种文本批注模式（下划线 / 高亮徽章 / 边栏点）+ 图片坐标针脚 | 包含 Lite + 跨文件冲突穿透 + 多角色视角（逐条整改 / 审阅签核 / 下游防毒包） |
| 下一步动作 | 点击展开详情 → 开展下一步考据（离线检索包 / BYOK）或安全改写 Diff | 包含 Lite + 四类非破坏性外骨骼补丁挂载（`note`/`evidence`/`risk`/`fix`）与离线 `report.html` |

---

## 快速开始

需要 Node.js >= 20。

```bash
npm install
npm run build
npm test
```

### 1. 启动本地交互式 Web 工作台（推荐）

```bash
node packages/cli/dist/index.js studio --port 4173
```

打开本地工作台后，即可一键切换 **Lite 轻量初始版 / Full 满载专业版**、加载内置示例（工作汇报、AIGC 设定与二进制测试图片、本仓库自身交付自检）、拖入本地文档或图片、在图片上直接点击挂载坐标针脚补丁，或按需在右上角填入会话级 BYOK API Key。

### 2. CLI 命令行审查与外骨骼导出

```bash
# 审查单份报告（默认 Lite 模式，零 API 离线运行）
node packages/cli/dist/index.js inspect examples/sample-report/q4-report.md --out /tmp/demo-lite

# 审查带基准母本、分镜表与 PNG/JPEG 测试图的完整项目（Full 模式）
node packages/cli/dist/index.js inspect examples/sample-aigc --mode full --profile aigc-creative --out /tmp/demo-full

# 挂载一条非破坏性外骨骼补丁（绝不修改原文件）
node packages/cli/dist/index.js patch add --dir /tmp/demo-full --type risk --summary "占位图服饰待重绘" --content "shot-01 为初版占位图，终版渲染前须去除金属灯笼。" --confirm

# 对当前软件仓库执行自身交付自检（对照 docs/SPEC-v0.1.md 与 docs/PRINCIPLES.md）
node packages/cli/dist/index.js self-check
```

### 3. 可选 BYOK 深度语义审查

`VeriMark` 严禁将任何 API Key 写入项目账本或 Git 仓库。如需开启语义交叉审查、专项考据与智能改写，可通过环境变量传入（支持 OpenAI 兼容 / Gemini / Anthropic / 本地 Ollama）：

```bash
VERIMARK_PROVIDER=openai-compatible \
VERIMARK_MODEL=gpt-4o-mini \
VERIMARK_API_KEY=your_key_here \
node packages/cli/dist/index.js inspect examples/sample-report/q4-report.md --byok
```

所有 BYOK 输出均经过 **防幻觉原文子串锚点校验**（原文中找不到的模型质疑会被自动拦截丢弃）并显式标注 `byok_llm`。

### 4. 加载 Chrome Manifest V3 网页实时标注插件原型

执行 `npm run build` 后，Chrome 打开 `chrome://extensions/` → 开启开发者模式 → 选择「加载已解压的扩展程序」→ 指向 `packages/extension/dist/`，即可在任意网页点击开启 Shadow DOM 非侵入实时标注与浮动索引栏。

---

## 仓库架构

```text
verimark/
├── packages/
│   ├── core/          # 零 DOM 依赖纯 TS 内核（解析、W3C 锚点、确定性取证、图片二进制取证、BYOK、外骨骼导出）
│   ├── cli/           # CLI 工具（inspect / studio / patch / self-check）与本地 Studio HTTP 服务
│   ├── web/           # Lite / Full 交互式 Web 工作台
│   └── extension/     # Chrome Manifest V3 网页实时标注插件原型
├── profiles/          # 6 套开放 JSON 审查模板（文章 / 学术作业 / 汇报 / AIGC / 软件交付 / 自定义）
├── examples/          # 独立构造的开放演示样本（工作汇报 + AIGC 设定与真实元数据测试图片）
├── docs/
│   ├── SPEC-v0.1.md   # V0.1 权威规格基准（SPEC-01 ~ SPEC-12）
│   └── PRINCIPLES.md  # 诚实度与工程红线
├── tests/             # Vitest 自动化测试套件
└── .verimark/         # 本工具对自己仓库跑出的真实交付自检报告与外骨骼补丁包
```

---

## 本仓库自身交付自检（Dogfooding）

本仓库根目录的 [.verimark/](.verimark/) 目录由 `verimark self-check` 对本仓库自身实时运行生成，以 [docs/SPEC-v0.1.md](docs/SPEC-v0.1.md) 和 [docs/PRINCIPLES.md](docs/PRINCIPLES.md) 为基准，反向核验本 README 宣称的命令与功能映射，并诚实记录了 V0.1 的已知能力边界（如暂不支持 Word/PDF 复杂排版解析与扫描件 OCR、图片暂未做像素级视觉语义审图）。

你可以直接查阅：
- [.verimark/audit-report.md](.verimark/audit-report.md)
- [.verimark/effective-overrides.md](.verimark/effective-overrides.md)
- [.verimark/human-signoff.md](.verimark/human-signoff.md)
- [.verimark/report.html](.verimark/report.html)（下载或本地打开即可交互浏览）

---

## License

MIT
