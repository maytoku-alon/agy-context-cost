# AGY Context & Cost Meter (`agy-context-meter`) — 正式设计文档

- **日期**: 2026-12-25
- **状态**: 待用户审批（已完成独立 Builder Check 盲审并合入全部决策）
- **源码仓库**: `~/Projects/agy-context-meter`
- **插件安装路径**: `~/.gemini/config/plugins/agy-context-meter`

---

## 1. 背景与目标（Intent & Why）

在 Antigravity 中日常使用 Agent 与 `/swarm` 时，缺少类似 DeepSeek Harness 生态中 `dsh-cost-meter` + `dsh-context` 那样开箱即用的**侧边栏实时上下文观测与费用计量体验**：

- 现有第三方 `antigravity-pulse` 边栏只展示精简的 Speed / Cache / 总占用百分比，完整历史账本与图表被迫放在外部 Python 桌面大屏（`usage_dashboard.html`）里，且缺少上下文分类拆解、Total/Delta 演进时间线、逐步内容浏览器、文件/命令活动以及子 Agent（Fleet）费用归因。
- 本项目构建一款**完全独立、零 Electron 魔改、零额外模型上下文开销**的官方合规 Antigravity 插件，把完整的实时监控与跨会话洞察直接融入 Antigravity 原生界面。

---

## 2. 目标、非目标与反目标

### 目标（Goals）
1. **双官方原生入口，告别外部大屏**：
   - **右侧边栏实时面板（Sidecar · `SIDECAR_UI_ENTRYPOINT_AUX_PANE`）**：自动跟随当前活跃会话实时刷新（无需模型调用工具），在聊天旁常驻展示当前会话上下文、浏览器与费用/家族树。
   - **左侧导航栏全宽洞察页（MCP App · `global` entrypoint）**：点左侧导航栏直接打开主窗口内全宽页面，承载跨会话趋势、8 周热力图、模型与工具排行、根会话聚合列表、数据导出与可编辑单价/预算设置。
2. **完整对标 `dsh-context` + `dsh-cost-meter` 核心能力（聚焦 Antigravity）**：
   - **右侧边栏 3 标签（舒展卡片风）**：
     - **Tab 1 · 上下文与演进**：当前上下文占用进度条（`used / max · %`）、**7 分类**彩色堆叠组成条与图例、可交互 **Context Timeline**（支持 `Step / Turn` 粒度切换与 `Total / Delta` 模式切换，带 `CHECKPOINT` 压缩与 `ERROR_MESSAGE` 事件旗标，悬停预览、点击联动定位）、模型与工具耗时拆分卡。
     - **Tab 2 · 浏览器与活动**：支持 **3 种查看范围切换**——`当前活跃段`（默认，压缩后活跃窗口，与 Tab 1 占用条 1:1 对齐）、`任意历史单步 (#N)`（可回看压缩前快照）、`全量历史`（Step 0 至今全部条目）；按 **7 分类**折叠展示每项 Token 大小、支持按大小/顺序排序与关键字/类型筛选，点击按需懒加载 `transcript_full.jsonl` 原文；附带**文件活动卡**（`read_file`/`write_file`/`edit_file`）与**命令执行卡**（`run_command` 及退出码）。
     - **Tab 3 · 费用与 Fleet**：本会话按轮次（可展开至单步 LLM 调用）与按模型拆解的 API 等价费用（未缓存输入、缓存命中、输出、缓存节省金额）、**全局日/月预算进度条**，以及 **Fleet 家族树**（根会话 + 子 Agent + Swarm worker 各自与汇总 Token/费用，支持 `window.sidecar.ui.toggleConversation` 一键跳转）。
   - **左侧全宽洞察页（MCP App `global`）**：
     - 时间范围筛选（`今日 / 7天 / 30天 / 全部`）+ 顶部 KPI 卡（总费用与缓存节省、总 Token、平均缓存命中率、活跃会话数与工具/命令次数）。
     - 每日费用 & Token 双指标趋势图 + **近 8 周活动热力图**（点击某天联动筛选 KPI 与会话列表）。
     - 模型费用排行 + 7 分类汇总组成环形图 + 高频工具/命令排行。
     - **按根会话聚合的会话卡片列表**（支持搜索、排序、按项目分组；卡片展示根会话及整个 Fleet 汇总费用、迷你 7 色组成条、轮次/步数、子 Agent 数量；点击抽屉查看子树详情；支持导出 JSON / CSV）。
     - **设置抽屉**：可编辑多模型单价表（含 >200K 长上下文阶梯价与缓存折扣）、默认币种 **`$`（可一键切 `¥` 与改汇率）**、全局日/月预算阈值、项目显示别名、中英双语切换（默认**简体中文**，支持切换 English）。
3. **零额外模型上下文开销**：
   - 不注册对话内 `/context` 或 `/cost` 工具；所有 MCP App 数据/设置工具严格标记 `visibility: ["app"]`。
   - `open_insights` 入口工具优先使用 `visibility: ["app"]`；实测验证若 Antigravity 宿主过滤 `["app"]` 的 `global` 入口，则仅保留这 1 个零参数入口工具（极低开销），其余全部工具仍为 `["app"]`。
4. **隐私与严格 CSP 合规**：
   - 本地缓存账本仅存数值与元数据，绝不持久化对话原文或工具输出正文。
   - 前端零外部 CDN（无外链脚本/字体），全部图表由 React SVG 自研，单文件 HTML 打包满足 Antigravity 严格 CSP。

### 非目标（Non-Goals）
- 不读取或合并 `~/.dsh` 历史账本，不接入 OpenCode / Claude Code 日志。
- 不支持自定义第三方 HTTP 余额端点查询。
- 不修改或替换已安装的 `antigravity-pulse` 插件。
- 不做 Electron 渲染层 DOM 注入、不扫描进程命令行、不调用未公开的内部 RPC（如 `RetrieveUserQuotaSummary` / `GetCascadeTrajectory`）。

### 反目标（Anti-Goals）
- 不能给模型注入多余工具定义造成上下文膨胀。
- 不能要求用户另开浏览器或外部桌面窗口才能看历史统计。
- 不能因全量重读大日志导致 16 GB 笔记本内存或 CPU 飙升。
- 不能因右侧边栏未打开而导致左侧全宽页打不开（双入口必须完全解耦独立可用）。

---

## 3. 官方数据源与已确认的统计口径

所有技术前提均已在本机 Antigravity（`hub-2.43.1`、Windows 11、Node `v24.15.0`、pnpm `10.15.1`）实测验证：

### 3.1 合规数据源
1. **会话日志（主数据源）**：`<appDataDir>/brain/<conversationId>/.system_generated/logs/transcript.jsonl` 与 `transcript_full.jsonl`。
   - `PLANNER_RESPONSE` 实测字段：`step_index`, `created_at`, `model`（如 `gemini-4-neon-xhigh`, `gemini-4-hydrogen-high`, `gemini-4-hydrogen-tiered-high` 等）, `input_tokens`, `cache_read_tokens`, `output_tokens`, `thinking`, `content`, `tool_calls`。
   - `CHECKPOINT` 实测字段：压缩检查点包含真实 `input_tokens`, `cache_read_tokens`, `output_tokens` 与 `# Resuming from a compaction` 正文（不含 `model` 字段）。
   - `GENERIC` 实测字段：`exit_code`, `created_at`, `content`（含 `Created At:` / `Completed At:` 耗时与工具返回）。
   - `USER_INPUT`、`SYSTEM_MESSAGE`、`ERROR_MESSAGE`。
2. **官方 `ConversationService`（元数据与会话树）**：当 `ANTIGRAVITY_LS_ADDRESS` 与 `ANTIGRAVITY_CSRF_TOKEN` 可用时，调用 `ListConversations`（传 `includeArchived: true` 覆盖归档会话并拉取子会话元数据）与 `GetConversation`，获取 `annotations.title`、`state.summary`、`state.runState`、`metadata.projectId`、`metadata.parentConversationId`、`metadata.rootConversationId`。
   - **离线/降级兜底**：若进程未注入 LS 环境变量，自动扫描 `<appDataDir>/brain/*`，结合首条 `USER_INPUT` 推导标题，并读取 `brain/<id>/.system_generated/swarm/members.json` 与日志中的 `invoke_subagent` 提取父子/Swarm 关系。

### 3.2 全部已敲定的统计口径（含 Builder Check 决策）
1. **统一 7 分类上下文组成体系（架构决策）**：
   全插件所有视图（Tab 1 堆叠条、时间线 `Total` 柱、Tab 2 浏览器、全局环形图、会话卡片迷你条）严格使用同一套 7 分类枚举与配色：
   1. `baseline` — 系统提示词与工具定义基线（`max(0, 活跃段首步实测 promptTokens - 首步前估算用户输入)`）
   2. `user` — 用户消息（`USER_INPUT`）
   3. `thinking` — 模型思考（`PLANNER_RESPONSE.thinking`）
   4. `assistant` — 助手回复正文（`PLANNER_RESPONSE.content`）
   5. `toolCalls` — 工具调用名称与参数（`PLANNER_RESPONSE.tool_calls`）
   6. `toolResults` — 工具返回结果（`GENERIC`）
   7. `system` — 系统消息与压缩摘要（`SYSTEM_MESSAGE` + `CHECKPOINT` 正文 + `ERROR_MESSAGE`）
   - 每步总上下文实测值：`promptTokens = (input_tokens ?? 0) + (cache_read_tokens ?? 0)`；各分类估算值（CJK ~1.5 字符/token，ASCII/代码 ~4 字符/token）按比例对齐至实测 `promptTokens`，并在界面标明“估算拆解 · 对齐实测总量”。
2. **压缩 `CHECKPOINT` 计费与浏览器 3 视图（用户拍板）**：
   - **计费**：带真实 Token 字段的 `CHECKPOINT` 继承其前一条 `PLANNER_RESPONSE` 的 `model`，**计入**会话及全局 Token、缓存与 API 等价费用，并在时间线上标注 `压缩` 事件旗标。
   - **Context Browser 3 种范围**：① `当前活跃段`（默认，仅最新一次压缩之后的条目，分类之和与 Tab 1 占用条 1:1 对齐）；② `历史单步 (#N)`（还原任意步骤的当时上下文快照，含压缩前）；③ `全量历史`（Step 0 至今全部条目合并浏览）。
3. **Fleet 聚合、去重与预算口径（用户拍板）**：
   - 全局会话列表按 `rootConversationId` **聚合为一张根会话卡片**（展示整个 Fleet 汇总费用/Token/轮次与子 Agent 数量；点开详情抽屉展开完整子树与单节点详情）。
   - 全局 KPI、每日趋势、模型排行及 Tab 3 **日/月预算进度条**均为**全局账户维度**，覆盖全部 Antigravity 会话（含子 Agent / Swarm 与已归档会话），严格按唯一 `conversationId` 聚合防重复计数。
   - 导出：JSON 包含根会话与子树结构；CSV 每行一个独立会话并附带 `conversationId`, `rootConversationId`, `parentConversationId`, `isSubagent` 字段（清晰可透视）。
4. **`transcript_full.jsonl` 增量流式度量（架构决策）**：
   - 为避免 `transcript.jsonl` 中约 25–30% 的 `truncated_fields` 截断大载荷导致分类占比和“按大小排序”失真：缓存失效时，`core/transcript.js` 按字节偏移流式扫描 `transcript_full.jsonl` 仅计算每行数值长度与行偏移索引，**立即丢弃文本不落盘**；缓存键绑定 `(transcript.size, transcript.mtimeMs, full.size, full.mtimeMs, analyzerVersion)`；点击展开某步原文时再按记录的行字节偏移 $O(1)$ 直读单行。
5. **Step vs Turn 粒度（架构决策）**：
   - Tab 1 时间线提供显式 **`按步 (Step)` / `按轮 (Turn)`** 切换开关（默认 `Step`，每根柱对应 1 次 LLM 调用，点击 1:1 定位到 Tab 2 对应步骤；切 `Turn` 则按 `USER_INPUT` 聚合）。
   - Tab 3 费用表默认按 **User Turn** 汇总，每行可点击展开为内部各次 LLM 调用明细。
   - 会话卡片同时展示轮次与步数（如 `4 轮 · 38 步`）。
6. **项目分组与名称解析（架构决策）**：
   - LS 可用时按 `metadata.projectId` 分组，并自动从该组会话文件/命令工具路径的公共工作区前缀推导人类可读项目名（如 `Projects/agy-context-meter`），同时支持在设置中配置 `projectAliases` 覆盖显示名。
   - LS 不可用时降级按推导出的工作区目录分组，无法推导的归入 `未分组`。

---

## 4. 选定架构（方案 A）

已选定 **方案 A：共享纯 Node ESM 核心库 + React/Vite 单包构建双前端（Sidecar 与 MCP App 独立运行）**。

- 相比“零构建 Vanilla JS”（方案 B）：避免了复杂时间线、7 分类浏览器、热力图交叉筛选与设置表单的手写 DOM 状态灾难，且遵循 `mcp-app-development` 规范使用官方 `@modelcontextprotocol/ext-apps` SDK。
- 相比“Sidecar 单后端 + MCP 薄代理”（方案 C）：Sidecar 与 MCP Server 各自直接导入 `packages/core` 并共享 `${PLUGIN_DATA}` 原子写 JSON 文件，**彻底解耦**，用户无论先点左侧全局页还是先开右侧边栏都能独立秒开。

### 仓库结构（`agy-context-meter`）
```text
agy-context-meter/
├── package.json                       # pnpm workspace + build/test/deploy 脚本
├── pnpm-workspace.yaml
├── docs/superpowers/specs/
│   └── 2026-12-25-agy-context-meter-design.md
├── packages/
│   ├── core/                          # 纯 Node 24 ESM，零外部运行时重依赖
│   │   ├── src/
│   │   │   ├── paths.js               # 解析 appDataDir / brainRoot / pluginDataDir
│   │   │   ├── tokenizer.js           # CJK + 代码感知 Token 估算器
│   │   │   ├── pricing.js             # 内置分层价目表(>200K阶梯+缓存折扣) + USD/CNY 计算
│   │   │   ├── settings.js            # 原子写 settings.json (币种/汇率/语言/预算/自定义单价/项目别名)
│   │   │   ├── transcript.js          # 双文件流式解析器 + 行字节偏移索引 + 按需单行读取
│   │   │   ├── analyzer.js            # 7分类组成/对齐、Step&Turn Total/Delta 时间线、耗时、文件与命令活动
│   │   │   ├── conversations.js       # ConversationService 客户端 + 磁盘/Swarm 兜底 + Fleet 家族树
│   │   │   ├── insights.js            # 数值型会话缓存、日/周/月趋势、8周热力图、排行、预算统计、JSON/CSV导出
│   │   │   └── index.js
│   │   └── test/                      # node:test 单元测试与脱敏真实日志回归测试
│   ├── ui/                            # 共享 React 18 + TypeScript 舒展卡片组件库与自研 SVG 图表
│   │   ├── src/
│   │   │   ├── i18n.ts                # 简体中文(默认) + English 词典
│   │   │   ├── theme.css              # Antigravity 亮/暗主题变量映射 + 舒展卡片设计令牌
│   │   │   ├── types.ts               # 与 core 严格对齐的数据契约
│   │   │   ├── components/            # Card, KpiCard, ContextStackedBar, ContextTimelineChart,
│   │   │   │                          # TimingBreakdownCard, ContextBrowser, ActivityCards,
│   │   │   │                          # CostAndBudgetCard, FleetTreeCard, TrendChart,
│   │   │   │                          # ActivityHeatmap, CompositionDonut, SessionList, SettingsDrawer
│   │   │   └── entries/
│   │   │       ├── sidecar.tsx        # 右侧边栏入口 (window.sidecar.fetch + ETag 轮询)
│   │   │       └── global-insights.tsx # 左侧全宽页入口 (@modelcontextprotocol/ext-apps)
│   │   ├── vite.sidecar.config.ts     # 构建 Sidecar Web 资源
│   │   └── vite.mcpapp.config.ts      # vite-plugin-singlefile 单 HTML 构建(严格 CSP)
│   ├── sidecar/                       # Sidecar 后端 (SIDECAR_UI_ENTRYPOINT_AUX_PANE)
│   │   ├── sidecar.json
│   │   └── src/
│   │       ├── sdk.js                 # sidecar_sdk 加载器(ESM + Windows NODE_PATH CJS 回退)
│   │       └── main.js                # SidecarApp HTTP 路由 + 本地 127.0.0.1 独立预览模式
│   └── mcp-server/                    # MCP App 后端 (global 左侧导航栏入口)
│       └── src/
│           └── index.js               # Stdio MCP Server (ui://agy-context-meter/insights.html + app-only tools)
├── plugin/                            # 插件打包模板
│   ├── plugin.json                    # 严格仅用官方允许字段
│   ├── mcp_config.json                # 使用 ${PLUGIN_ROOT} 与 ${PLUGIN_DATA}
│   ├── README.md
│   └── assets/logo.svg                # 128x128 透明底双主题高对比度矢量图标(含10%留白)
└── scripts/
    └── deploy-plugin.mjs              # 一键构建并部署到 ~/.gemini/config/plugins/agy-context-meter
```

---

## 5. 接口契约与内置定价表

### 5.1 Sidecar HTTP 接口（仅监听 `127.0.0.1`）
- `GET /api/health` — 健康状态、插件版本、LS 连通性。
- `GET /api/session?conversationId=&etag=&scope=active|all&stepIndex=` — 返回当前会话完整分析（7 分类组成、Step/Turn Total & Delta 时间线、耗时、浏览器索引元数据、文件/命令活动、按轮/模型费用、全局日/月预算进度、Fleet 家族树）；未变化返回 `{ unchanged: true, etag }`。
- `GET /api/step?conversationId=&stepIndex=` — 利用行字节偏移按需直读 `transcript_full.jsonl` 单步完整正文（单次上限 512 KB，超出给截断提示）。
- `GET /api/settings` & `POST /api/settings` — 读写 `${PLUGIN_DATA}/settings.json`。
- `GET /api/export?conversationId=&format=json|csv` — 导出当前会话明细。

### 5.2 MCP App 接口（`packages/mcp-server`）
- **资源**: `ui://agy-context-meter/insights.html`（MIME `text/html;profile=mcp-app`，支持 `AGY_METER_INSIGHTS_HTML` 环境变量热重载）。
- **入口工具**: `open_insights`（声明 `entrypoints: [{ type: "global", title: "上下文与费用" }]`，优先 `visibility: ["app"]`，集成验证确认宿主支持情况）。
- **App 专用工具（均 `visibility: ["app"]`）**: `get_insights`、`get_session_detail`、`get_step_content`、`get_settings`、`save_settings`、`export_insights`。

### 5.3 默认参考单价表（USD / 1M tokens，设置页完全可编辑）

| 模型 / 匹配前缀 | 默认窗口 | 输入 (≤200K) | 输入 (>200K) | 缓存命中 | 输出 (≤200K) | 输出 (>200K) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `gemini-4-neon*` | 1,000,000 | \$2.00 | \$4.00 | \$0.20 | \$12.00 | \$18.00 |
| `gemini-4-carbon*` / `gemini-4-helium*` | 1,000,000 | \$1.25 | \$2.50 | \$0.125 | \$10.00 | \$15.00 |
| `gemini-4-hydrogen*` | 1,000,000 | \$0.30 | \$0.60 | \$0.03 | \$2.50 | \$3.75 |
| `gemini-2.5-pro*` / `gemini-3*pro*` | 1,048,576 | \$1.25 | \$2.50 | \$0.125 | \$10.00 | \$15.00 |
| `gemini-2.5-flash*` / `gemini-3*flash*` | 1,048,576 | \$0.30 | \$0.60 | \$0.03 | \$2.50 | \$3.75 |
| `claude-opus-*` | 1,000,000 | \$15.00 | \$15.00 | \$1.50 | \$75.00 | \$75.00 |
| `claude-sonnet-*` | 1,000,000 | \$3.00 | \$6.00 | \$0.30 | \$15.00 | \$22.50 |
| `gpt-oss-120b*` / `gpt-4o*` / `gpt-5*` | 128,000 | \$2.50 | \$2.50 | \$1.25 | \$10.00 | \$10.00 |
| 未匹配兜底模型 | 200,000 | \$1.00 | \$2.00 | \$0.10 | \$5.00 | \$7.50 |

- 默认货币：`USD ($)`；默认汇率 `1 USD = 7.25 CNY`；默认全局日预算 `\$10`、月预算 `\$100`；缓存节省 = `cacheReadTokens / 1e6 × (effectiveInputRate - cacheReadRate)`。

---

## 6. 验证与交付标准

1. **核心层自动化测试**：`node:test` 覆盖双文件解析、CJK/代码 Token 估算、7 分类基线对齐、`CHECKPOINT` 计费与三视图切换、>200K 阶梯价与缓存节省、Fleet 聚合去重、原子设置持久化、JSON/CSV 导出，以及针对脱敏真实日志样本的回归测试。
2. **协议与端到端测试**：Sidecar HTTP API 测试（ETag 304/unchanged、按需单步读取、安全路径边界）；MCP Server 真实 stdio 协议测试（`tools/list`, `resources/read` 校验 `text/html;profile=mcp-app` 及单文件大小 < 10 MiB、全工具调用结果 < 1 MiB）。
3. **无头浏览器真实渲染验收**：在亮/暗双主题、中/英双语下分别验证 Sidecar（380px 窄边栏 + 900px 最大化）与 MCP App 全局页（1280px）交互流程、控制台零报错、无布局溢出，并截图留证。
4. **插件实装验证**：部署至 `~/.gemini/config/plugins/agy-context-meter`，通过 `GetAllPlugins` 确认插件与 MCP/Sidecar 均被 Antigravity 正确识别，并给出 `customization://agy-context-meter` 与 `sidecar://agy-context-meter/panel/` 一键直达链接。

---

## 7. 留给实施阶段自行决定的细节
- 舒展卡片风的具体色板微调（在 Antigravity 宿主 CSS 变量框架内）、卡片间距/圆角与动效微调；
- SVG 图表 Tooltip 防溢出定位细节与内部辅助函数拆分；
- Swarm 并行实施时的任务切片、测试夹具与构建脚本组织。
