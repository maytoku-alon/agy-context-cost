# AGY Context & Cost — 时间范围默认记忆 & GitHub 风格自适应全年热力图设计文档

> **日期**：2026-12-25  
> **范围**：`agy-context-meter` 插件小中规模功能升级（覆盖 `core`、`mcp-server`、`sidecar`、`ui`）  
> **已选方案**：方案 1（后端全年 53 周对齐数据 + 前端 0ms 瞬切 4 档 + 容器宽度自适应折叠/展开 + `settings.json` 统一持久化）

---

## 1. 目标与意图

解决全局洞察页（「上下文与费用」）两项实际高频痛点，并顺带修复一处日历对齐缺陷：

1. **时间范围默认值与记忆**：顶部全局 `今日 / 7天 / 30天 / 全部` 每次打开都会重置为 `全部`，无法按个人习惯固定默认或自动停留在上次查看的范围。
2. **GitHub 风格全年热力图 + 动态折叠/展开**：当前热力图固定为最近 8 周（56 天），在宽屏卡片里空白过多，且无法回看全年记录；另一方面，新装或短期使用时只有几周有数据，直接铺满一整年又会显得大片空白。希望具备 GitHub 贡献图质感，**短期活跃时自动折叠成趋势图右侧的紧凑小块，随使用时长拉长或手动切大视野时根据窗口实际宽度自动展开为全宽贡献图**（并照顾 2560×1440 等高分宽屏）。
3. **日历星期对齐修复**：修复现有热力图按 `今天 - 55 天` 排列导致左侧 `一 / 三 / 五 / 日` 标签与真实星期错位的问题，统一为标准周一–周日日历网格。

### 非目标
- 不新增独立于顶部的第二套会话列表时间筛选器（保持全页 KPI、图表、会话列表口径一致）。
- 不更改现有 Sidecar 右侧边栏的实时单会话主流程（仅通过共用设置抽屉同步新设置项）。
- 不增加任何外部依赖或 CDN 资源（继续保持严格 CSP 单文件打包）。

---

## 2. 备选方案对比（已选方案 1）

| 方案 | 做法 | 取舍 | 结论 |
|---|---|---|---|
| **方案 1（已选）** | 后端一次返回周一–周日对齐的全年 53 周热力图数据；前端 0ms 瞬切 `自动 / 3月 / 半年 / 全年`；`ResizeObserver` 实测容器宽度动态决定并排折叠或 12 列全宽展开；`settings.json` 持久化默认范围与视野记忆 | 多一段容器宽度测量逻辑，但跨 1280 / 1440 / 2560 分辨率全部自洽，视野切换零延迟 | **采用** |
| 方案 2 | 数据与记忆同方案 1，但布局按档位硬切并排/整行，不做容器测量 | 实现更简单，但无法感知 2560 宽屏或窄分屏，宽屏下本可并排也会强换行 | 放弃 |
| 方案 3 | 热力图始终独立整行 + 手动折叠按钮，切视野走后端重查 | 每次切换有 IPC/加载延迟，短期数据占整行不够紧凑 | 放弃 |

---

## 3. 详细设计

### 3.1 设置持久化与时间范围解析（`core` + `mcp-server` + `sidecar`）

#### `settings.json` 新增字段（100% 向后兼容）
在 `DEFAULT_SETTINGS` 与 `validateSettings()` 中新增 3 个枚举校验字段：

| 字段 | 允许值 | 默认值 | 语义 |
|---|---|---|---|
| `defaultRange` | `'last' \| 'today' \| '7d' \| '30d' \| 'all'` | `'last'` | 打开页面时的默认范围策略；`'last'` 表示跟随上次查看 |
| `lastViewedRange` | `'today' \| '7d' \| '30d' \| 'all'` | `'all'` | 最近一次在顶栏点击的范围（静默更新） |
| `heatmapRange` | `'auto' \| '3m' \| '6m' \| '1y'` | `'auto'` | 热力图最近选择的视野档位 |

新增并导出纯函数 `resolveEffectiveRange(settings, explicitRange)`：
1. 若调用方显式传入合法 `explicitRange`（`today | 7d | 30d | all`），直接使用。
2. 否则若 `settings.defaultRange` 为固定范围（`today | 7d | 30d | all`），返回 `settings.defaultRange`。
3. 否则（`defaultRange === 'last'`），返回合法的 `settings.lastViewedRange`（兜底 `'all'`）。

#### 后端接口行为
- `getGlobalInsights(opts)`、`mcp-server` 的 `open_insights` / `get_insights`、以及 `sidecar` 的 `/api/insights`：当未显式传 `range` 参数时，改用 `resolveEffectiveRange(settings)` 解析初始生效范围，不再写死 `'all'`。
- `save_settings` 工具 schema 与校验逻辑透传并保存上述 3 个字段；Sidecar 的 `/api/insights?range=all`（最近会话下拉）因显式传了 `range=all`，不受影响。
- **零闪烁首屏**：`GlobalInsightsApp` 首次拉取数据时调用 `get_insights({})`（不传 `range`），由服务端一次返回已按 `settings.json` 生效的 `range` 与完整数据，避免先闪 `全部` 再跳到 `今日/7天`。
- **静默记忆**：用户在顶栏切换 `今日 / 7天 / 30天 / 全部` 时，立即刷新页面数据并静默调用 `save_settings({ lastViewedRange: nextRange })`（不覆盖固定的 `defaultRange`，也不触发重复刷新）。
- **设置抽屉 (`SettingsDrawer.tsx`)**：在「常规设置」卡片新增「默认时间范围」与「热力图默认视野」下拉/分段控制；当「默认时间范围」选为「跟随上次查看」时，下方附注当前已记忆的范围；点击「恢复默认」同步还原三项默认值。

---

### 3.2 标准周一–周日对齐的全年 53 周热力图数据（`core` + `mcp-server`）

#### `buildActivityHeatmap(sessions, now)` 升级
- **标准日历对齐**：
  - 取本地 `now` 对应星期索引 `endMonIndex = (now.getDay() + 6) % 7`（`0=周一 .. 6=周日`）。
  - 本周周一 `currentWeekMonday = addLocalDays(now, -endMonIndex)`。
  - 起点 `startDateObj = addLocalDays(currentWeekMonday, -52 * 7)`，终点为 `now`，共生成 **53 个完整日历周列（365–371 天）**，保证每列第 0 行恒为周一、最后一周精确止于今天。
- **单元格与元信息字段**：
  - 保留原有 `date`、`weekday`（JS `0=Sun..6=Sat` 兼容）、`weekIndex`（`0..52`）、`costUsd`、`totalTokens`、`steps`、`sessions`、`level`（`0..4`）；新增 `dayOfWeekMon`（`0=Mon..6=Sun`）。
  - `heatmap` 对象新增元信息：`totalWeeks`（53）、`firstActiveDate`（年内最早 `steps > 0` 的 `YYYY-MM-DD`，无则 `null`）、`activeDays`（活跃天数）、`activeSpanWeeks`（从 `firstActiveDate` 所在周一到本周的周跨度，`0..53`）。
- **MCP App 体积守卫**：
  - `compactOpenInsightsPayload` 移除旧的 `.slice(-56)` 截断，在 <96 KB 预算内完整保留 53 周热力图；仅当总载荷超限时按「先裁剪尾部会话 → 再降级至近 26 周热力图」顺序兜底（后续 `get_insights` 始终在 920 KB 预算内返回全量 53 周）。

---

### 3.3 GitHub 风格热力图组件与容器宽度自适应布局（`ui`）

#### 4 档视野切片（前端 0ms 瞬切）
卡片右上角提供紧凑分段开关 **`自动 | 3月 | 半年 | 全年`**（EN：`Auto | 3M | 6M | 1Y`），切换时即时重算视图并静默持久化 `heatmapRange` 到 `settings.json`：

- **`auto`（智能自适应，默认）**：
  - 找出 53 周内首个活跃周 `firstActiveCol`；
  - 无活跃数据时展示最近 `8` 周；
  - 活跃跨度极短（`1–2` 周）时展示 `Math.max(4, activeSpanWeeks + 2)` 周（自动折叠成 4 周左右紧凑小块，既无大片空白也不致窄成一条细缝）；
  - 活跃跨度 `≥3` 周时展示 `Math.min(53, Math.max(8, activeSpanWeeks + 1))` 周（左侧保留 1 周留白上下文，随使用自然平滑拉长至全年 53 周）。
- **`3m`**：展示最近 `13` 周。
- **`6m`**：展示最近 `26` 周。
- **`1y`**：展示全年 `53` 周。

#### GitHub 贡献图视觉规范
- **行轴**：固定 7 行（周一至周日），左侧仅标注 `一 / 三 / 五`（EN：`Mon / Wed / Fri`）。
- **列轴**：顶部按真实公历月份切换位置显示 `1月..12月`（EN：`Jan..Dec`），强制最小像素间隔 `≥34px` 防止相邻月标重叠。
- **方格样式**：圆角 `rx=3`，无数据格带极淡描边增强网格秩序感，选中日期加清晰 `2px` 高亮边框；悬浮浮层智能避让左右边界，展示日期+星期、等效费用、Token 与会话数；点击日期继续保持与整页 KPI / 趋势图 / 会话列表的双向交叉筛选。
- **副标题与汇总**：动态呈现当前视图范围、跨度周数与活跃天数（例如 `活跃跨度 7 周 · 11-09 ~ 12-25 · 12 个活跃日`）。

#### 分辨率与容器宽度自适应折叠/展开（`ResizeObserver`）
- **宽屏适配**：在 `@media (min-width: 1920px)` 下将 `.agy-insights-shell` 的 `max-width` 从 `1440px` 放宽至 `1680px`，让 2560×1440 显示器视野更从容。
- **动态并排/展开判定**：
  - 用 `ResizeObserver` 实测第二行网格容器宽度 `rowWidth`。
  - 计算右栏（5/12 宽）可用内容宽度：`sideSlotInnerWidth = (rowWidth - 18) * (5 / 12) - 40`。
  - 计算当前热力图周数所需的舒适最小宽度：`neededWidth = 36 + visibleWeeks * 19`。
  - 当 `rowWidth > 1080` 且 `neededWidth <= sideSlotInnerWidth` 时：**保持左 7 趋势图 + 右 5 热力图紧凑并排**（例如 2560 屏下 `自动`、`3月` 乃至 `半年` 都能自然并排；1440 屏下 `自动` 与 `3月` 并排）。
  - 一旦 `neededWidth > sideSlotInnerWidth`（如切到 `全年 53 周`，或在 1280/1440 屏下切到 `半年`）：**自动展开为上下两行 12 列全宽卡片**，趋势图与 53 周 GitHub 热力图各自舒展铺满，无需挤压方格。
  - 在窄窗口（`<800px`）查看 `全年` 时启用卡片内平滑横向滚动，并自动滚动到最右侧最新日期。

---

## 4. 留给实现与验证的细节（Swarm 分工边界）

- **`core-eng`**：更新 `packages/core/src/{settings.js,insights.js,index.js}` 与核心单测（覆盖 `resolveEffectiveRange`、3 个新设置项校验、53 周周一对齐边界、跨年日历与元信息计算）。
- **`backends-eng`**：更新 `packages/mcp-server/src/{tools-schema.js,index.js}`、`packages/sidecar/src/main.js` 及两套后端单测（省略 `range` 时生效设置优先级、`open_insights` 53 周载荷 <96 KB、保存新设置项）。
- **`ui-eng`**：更新 `packages/ui/src/{types.ts,constants.ts,adapters.ts,i18n.ts,theme.css}`、`ActivityHeatmap.tsx`、`SettingsDrawer.tsx`、`entries/global-insights.tsx`、`demoData.ts` 及 Vitest 单测，完成构建。
- **`verifier`**：部署插件、运行全量 `pnpm test`、在 Playwright 下实测 1280px / 1440px / 2560px（或 1920px+）宽屏、浅色与深色模式、4 档热力图切换、折叠→展开跃迁、日期交叉筛选、以及重开页面后范围记忆生效验证，并刷新 live MCP 服务。
