# AGY Context & Cost (`agy-context-meter`)

面向 **Google Antigravity** 的原生上下文观测与 API 等价费用计量插件。  
无需外部桌面大屏、无需 Electron 魔改、零额外模型上下文开销，通过 Antigravity 官方 **Sidecar** 与 **MCP App** 双入口无缝融入主界面。

Real-time context observability, step/turn evolution timelines, lazy transcript browsing, API-equivalent cost accounting, and multi-agent Fleet rollup built natively for Antigravity.

---

## 核心特性 / Highlights

### 1. 右侧边栏实时面板 (`Context & Cost` · Sidecar `AUX_PANE`)
- **自动跟随当前活跃会话**（也支持下拉切换最近历史会话），基于 ETag 增量刷新，支持亮/暗主题与中英双语（默认简体中文）。
- **Tab 1 · 上下文与演进**：活跃上下文占用条、统一 **7 分类**组成拆解（基线 / 用户 / 思考 / 回复 / 工具调用 / 工具返回 / 系统与压缩，对齐实测 `promptTokens`）、`按步 (Step)` / `按轮 (Turn)` 与 `总量 / 增量` 双维时间线、模型推理 vs 工具执行耗时拆分。
- **Tab 2 · 浏览器与活动**：支持 `当前活跃段` / `历史单步 #N` / `全量历史` 3 种模式；点击条目按字节偏移 $O(1)$ 懒加载 `transcript_full.jsonl` 原文；内置文件读写与命令执行活动卡片。
- **Tab 3 · 费用与 Fleet**：可展开的轮次 → 单步费用明细、>200K 长上下文阶梯计价、缓存命中节省金额、全局日/月预算进度条、Subagent / Swarm 家族树一键跳转、JSON/CSV 导出。

### 2. 左侧导航栏全宽洞察页 (`上下文与费用` · MCP App `global`)
- **零模型上下文开销**：全部 7 个 MCP 工具均声明 `visibility: ["app"]`，不会向模型上下文注入多余工具定义。
- **全局时间范围默认与记忆**：支持 `今日 / 7天 / 30天 / 全部`，在设置中可选「跟随上次查看（默认）」或固定默认范围，持久化至 `settings.json`，打开零闪烁直出。
- **GitHub 风格 53 周自适应热力图**：标准周一–周日日历对齐；卡片内 0ms 瞬切 `自动 | 3月 | 半年 | 全年`；短期活跃自动折叠并排在趋势图旁，跨度拉长或切大视野时依据实际窗口宽度（适配至 2560×1440 宽屏）自动展开为整行 12 列贡献图；点击任意日期联动交叉筛选整页。
- **Fleet 根会话聚合（零重复计数）**：同一个主会话派生的所有 Subagent 与 `/swarm` Worker 统一归并至根会话卡片，支持卡片内直接展开查看全部成员占比与明细，点击任意成员可进入详情抽屉深入分析。
- **可编辑计量设置**：支持自定义模型单价表（含 >200K 阶梯与缓存价）、美元 `$` / 人民币 `¥` 一键切换与汇率调整、全局日/月预算阈值、项目显示别名。

---

## 隐私与安全 / Privacy & Compliance

- **100% 本地与官方接口**：仅读取本地 Antigravity 日志（`transcript.jsonl` / `transcript_full.jsonl`、`swarm/members.json`）与官方 `ConversationService`。
- **零原文缓存**：`${PLUGIN_DATA}` 中仅持久化数值统计、行字节偏移与偏好设置，绝不将对话原文或工具输出落盘到缓存。
- **严格 CSP 合规**：前端零外部 CDN 依赖（无外链脚本/样式/字体），MCP App 打包为自包含单文件 HTML。

---

## 快速开始 / Quick Start

### 环境要求
- Node.js `>= 24.0.0`
- pnpm `>= 10`
- Google Antigravity

### 安装、构建、测试与一键部署

```bash
# 1. 安装依赖
pnpm install

# 2. 运行全部单元测试（core / ui / sidecar / mcp-server）
pnpm test

# 3. 构建并部署到 Antigravity 插件目录 (~/.gemini/config/plugins/agy-context-meter)
pnpm deploy:plugin
```

部署完成后，在 Antigravity 中开启或重载 **AGY Context & Cost** 插件即可：
- 点击左侧导航栏 **「上下文与费用」** 打开全宽洞察页；
- 在任意对话右侧边栏打开 **「Context & Cost」** 实时面板。

### 本地浏览器独立预览（开发调试）

```bash
pnpm build
node packages/sidecar/src/main.js
# 访问 http://127.0.0.1:18923/ （Sidecar）或 http://127.0.0.1:18923/insights.html?preview=http （全局洞察页）
```

---

## 仓库结构 / Monorepo Layout

```text
agy-context-meter/
├── packages/
│   ├── core/        # 纯 Node ESM 核心解析、7 分类对齐、阶梯计价、Fleet 聚合、53 周热力图与设置持久化
│   ├── ui/          # React 18 + TypeScript + Vite 双目标构建（Sidecar 经典包 + MCP App 单文件 HTML）
│   ├── sidecar/     # Antigravity Sidecar 后端 (AUX_PANE) 与本地独立预览服务器
│   └── mcp-server/  # Stdio MCP App 服务器 (global entrypoint + app-only tools)
├── plugin/          # Antigravity 插件清单 (plugin.json / mcp_config.json / logo.svg)
├── scripts/         # deploy-plugin.mjs 一键构建与部署脚本
└── docs/            # 架构与功能设计规格文档
```

---

## License

[MIT](./LICENSE)
