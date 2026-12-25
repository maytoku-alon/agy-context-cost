import type { CategoryKey, LanguageCode } from './types';

export interface Dictionary {
  appTitle: string;
  insightsTitle: string;
  live: string;
  refresh: string;
  refreshing: string;
  settings: string;
  close: string;
  save: string;
  saving: string;
  saved: string;
  cancel: string;
  reset: string;
  copy: string;
  copied: string;
  exportJson: string;
  exportCsv: string;
  loading: string;
  noData: string;
  noSessionTitle: string;
  noSessionDesc: string;
  recentSessionsTitle: string;
  viewingHistorical: string;
  returnToActive: string;
  followActiveOption: string;
  switchSessionLabel: string;
  errorTitle: string;
  retry: string;

  // Categories
  categories: Record<CategoryKey, string>;
  categoryShort: Record<CategoryKey, string>;

  // Summary card
  activeContext: string;
  sessionCost: string;
  todayGlobalCost: string;
  cacheHitRate: string;
  cacheSavings: string;
  compactions: string;
  estimatedAlignedTip: string;
  estimatedAlignedBadge: string;

  // Sidecar Tabs
  tabContext: string;
  tabBrowser: string;
  tabCostFleet: string;

  // Tab 1: Context & Timeline
  contextComposition: string;
  contextTimeline: string;
  byStep: string;
  byTurn: string;
  modeTotal: string;
  modeDelta: string;
  flagCompaction: string;
  flagError: string;
  flagModelSwitch: string;
  flagSubagent: string;
  clickBarToInspect: string;
  timingBreakdown: string;
  modelTime: string;
  toolTime: string;
  avgModelLatency: string;
  avgToolLatency: string;
  turnsUnit: string;
  stepsUnit: string;
  callsUnit: string;

  // Tab 2: Browser & Activity
  scopeActive: string;
  scopeStep: string;
  scopeAll: string;
  activeAlignedNote: string;
  stepSnapshotNote: string;
  allHistoryNote: string;
  sortBySize: string;
  sortByOrder: string;
  searchPlaceholder: string;
  allKinds: string;
  itemsCount: string;
  stepLabel: string;
  turnLabel: string;
  viewFormatted: string;
  viewRaw: string;
  loadingStep: string;
  truncatedNotice: string;
  fileActivity: string;
  commandActivity: string;
  noFileActivity: string;
  noCommandActivity: string;
  openInPane: string;
  exitCode: string;

  // Tab 3: Cost & Fleet
  globalBudgets: string;
  dailyBudget: string;
  monthlyBudget: string;
  editBudgets: string;
  costByTurn: string;
  costByModel: string;
  turnColumn: string;
  uncachedInput: string;
  cacheRead: string;
  outputTokens: string;
  costColumn: string;
  savedColumn: string;
  over200kBadge: string;
  fleetTree: string;
  fleetRollupTotal: string;
  fleetSelf: string;
  fleetSubtree: string;
  fleetMembersTitle: string;
  fleetRootLabel: string;
  fleetSubagentsLabel: string;
  fleetAgentsTotal: string;
  fleetCostSplit: string;
  inspectingMember: string;
  backToRoot: string;
  jumpToConversation: string;
  currentBadge: string;
  subagentBadge: string;
  noFleetChildren: string;

  // Global Insights
  rangeToday: string;
  range7d: string;
  range30d: string;
  rangeAll: string;
  filteredByDate: string;
  clearDateFilter: string;
  kpiTotalCost: string;
  kpiTotalTokens: string;
  kpiAvgCacheHit: string;
  kpiActiveSessions: string;
  kpiToolsAndCmds: string;
  dailyTrendTitle: string;
  metricBoth: string;
  metricCost: string;
  metricTokens: string;
  heatmapTitle: string;
  heatmapHint: string;
  heatmapLess: string;
  heatmapMore: string;
  heatmapRangeAuto: string;
  heatmapRange3m: string;
  heatmapRange6m: string;
  heatmapRange1y: string;
  heatmapSubtitleSpan: string;
  heatmapSubtitleEmpty: string;
  monthsShort: string[];
  weekdaysFull: string[];
  modelRankingTitle: string;
  compositionDonutTitle: string;
  topActivityTitle: string;
  toolsTab: string;
  commandsTab: string;
  sessionListTitle: string;
  searchSessions: string;
  sortRecent: string;
  sortCost: string;
  sortTokens: string;
  sortContext: string;
  groupByProject: string;
  ungrouped: string;
  subagentsCount: string;
  sessionDetailTitle: string;
  openSessionDetail: string;
  backToSessions: string;

  // Settings Drawer
  settingsTitle: string;
  sectionGeneral: string;
  currencyLabel: string;
  exchangeRateLabel: string;
  languageLabel: string;
  defaultRangeLabel: string;
  rangeRememberLast: string;
  rememberedRangeHint: string;
  defaultHeatmapLabel: string;
  sectionBudgets: string;
  dailyBudgetUsd: string;
  monthlyBudgetUsd: string;
  sectionPricing: string;
  pricingNote: string;
  modelPattern: string;
  contextWindow: string;
  inputRate: string;
  inputOver200kRate: string;
  cacheReadRate: string;
  outputRate: string;
  outputOver200kRate: string;
  addCustomModel: string;
  modelPatternPlaceholder: string;
  removeModel: string;
  sectionAliases: string;
  aliasesNote: string;
  projectKeyPlaceholder: string;
  projectAliasPlaceholder: string;
  addAlias: string;

  // Time
  justNow: string;
  minutesAgo: string;
  hoursAgo: string;
  daysAgo: string;
  weekdaysShort: string[];
}

const zh: Dictionary = {
  appTitle: '上下文与费用',
  insightsTitle: '全局上下文与费用洞察',
  live: '实时',
  refresh: '刷新',
  refreshing: '刷新中',
  settings: '设置',
  close: '关闭',
  save: '保存设置',
  saving: '保存中…',
  saved: '已保存',
  cancel: '取消',
  reset: '重置默认',
  copy: '复制',
  copied: '已复制',
  exportJson: '导出 JSON',
  exportCsv: '导出 CSV',
  loading: '正在加载遥测数据…',
  noData: '暂无数据',
  noSessionTitle: '未检测到活跃会话日志',
  noSessionDesc: '发送一条消息或在 Antigravity 中切换到一个已有对话后，面板将自动同步实时上下文与费用。',
  recentSessionsTitle: '最近历史会话',
  viewingHistorical: '正在查看历史会话',
  returnToActive: '返回跟随当前会话',
  followActiveOption: '跟随当前活跃会话',
  switchSessionLabel: '切换会话',
  errorTitle: '数据加载失败',
  retry: '重试',

  categories: {
    baseline: '系统基线',
    user: '用户消息',
    thinking: '模型思考',
    assistant: '助手回复',
    toolCalls: '工具调用',
    toolResults: '工具返回',
    system: '系统/压缩',
  },
  categoryShort: {
    baseline: '基线',
    user: '用户',
    thinking: '思考',
    assistant: '回复',
    toolCalls: '调用',
    toolResults: '返回',
    system: '系统',
  },

  activeContext: '当前活跃上下文',
  sessionCost: '本会话费用',
  todayGlobalCost: '今日全局费用',
  cacheHitRate: '缓存命中率',
  cacheSavings: '缓存节省',
  compactions: '次压缩',
  estimatedAlignedTip: '各分类按 CJK/代码感知估算并按比例对齐至模型实测总输入 Token。',
  estimatedAlignedBadge: '估算拆解 · 对齐实测总量',

  tabContext: '上下文与演进',
  tabBrowser: '浏览器与活动',
  tabCostFleet: '费用与 Fleet',

  contextComposition: '7 分类上下文组成',
  contextTimeline: '上下文演进时间线',
  byStep: '按步',
  byTurn: '按轮',
  modeTotal: '总量',
  modeDelta: '增量',
  flagCompaction: '压缩',
  flagError: '错误',
  flagModelSwitch: '切模',
  flagSubagent: '子 Agent',
  clickBarToInspect: '点击柱条定位到浏览器单步快照',
  timingBreakdown: '耗时拆分',
  modelTime: '模型推理',
  toolTime: '工具执行',
  avgModelLatency: '均次推理',
  avgToolLatency: '均次工具',
  turnsUnit: '轮',
  stepsUnit: '步',
  callsUnit: '次',

  scopeActive: '当前活跃段',
  scopeStep: '历史单步',
  scopeAll: '全量历史',
  activeAlignedNote: '仅包含最新压缩后的活跃上下文，总量与 Tab 1 占用条 1:1 对齐',
  stepSnapshotNote: '还原该步骤发送给模型时的上下文快照（支持回看压缩前状态）',
  allHistoryNote: '展示 Step 0 至今全部历史条目（跨压缩累计）',
  sortBySize: '按大小',
  sortByOrder: '按顺序',
  searchPlaceholder: '搜索步骤、工具或内容摘要…',
  allKinds: '全部类型',
  itemsCount: '项',
  stepLabel: '步',
  turnLabel: '轮',
  viewFormatted: '格式化',
  viewRaw: '原始 JSON',
  loadingStep: '按字节偏移直读原文中…',
  truncatedNotice: '单步内容超过展示上限，已安全截断',
  fileActivity: '文件活动',
  commandActivity: '命令执行',
  noFileActivity: '本会话暂无文件读写记录',
  noCommandActivity: '本会话暂无命令执行记录',
  openInPane: '在侧边栏打开文件',
  exitCode: '退出码',

  globalBudgets: '全局日 / 月预算',
  dailyBudget: '今日预算',
  monthlyBudget: '本月预算',
  editBudgets: '调整预算',
  costByTurn: '按轮次费用拆解',
  costByModel: '按模型汇总',
  turnColumn: '轮次 / 步骤',
  uncachedInput: '未缓存输入',
  cacheRead: '缓存读取',
  outputTokens: '输出',
  costColumn: '费用',
  savedColumn: '缓存节省',
  over200kBadge: '>200K 阶梯',
  fleetTree: 'Fleet 家族树',
  fleetRollupTotal: '家族汇总',
  fleetSelf: '自身',
  fleetSubtree: '含子树',
  fleetMembersTitle: 'Agent 家族成员清单',
  fleetRootLabel: '主会话',
  fleetSubagentsLabel: '子 Agent',
  fleetAgentsTotal: '共 {n} 个 Agent',
  fleetCostSplit: '费用占比（主会话 vs 子 Agent）',
  inspectingMember: '正在查看成员',
  backToRoot: '返回主会话',
  jumpToConversation: '跳转会话',
  currentBadge: '当前',
  subagentBadge: '子 Agent',
  noFleetChildren: '当前为独立会话，暂无子 Agent 或 Swarm 节点',

  rangeToday: '今日',
  range7d: '7天',
  range30d: '30天',
  rangeAll: '全部',
  filteredByDate: '已按日期筛选',
  clearDateFilter: '清除日期筛选',
  kpiTotalCost: '总等效费用',
  kpiTotalTokens: '总处理 Token',
  kpiAvgCacheHit: '平均缓存命中',
  kpiActiveSessions: '活跃根会话',
  kpiToolsAndCmds: '工具与命令',
  dailyTrendTitle: '每日费用与 Token 趋势',
  metricBoth: '双指标',
  metricCost: '费用',
  metricTokens: 'Token',
  heatmapTitle: '活动热力图',
  heatmapHint: '点击任意日期交叉筛选 KPI 与会话列表',
  heatmapLess: '少',
  heatmapMore: '多',
  heatmapRangeAuto: '自动',
  heatmapRange3m: '3月',
  heatmapRange6m: '半年',
  heatmapRange1y: '全年',
  heatmapSubtitleSpan: '活跃跨度 {weeks} 周 · {start} ~ {end} · {days} 个活跃日',
  heatmapSubtitleEmpty: '{start} ~ {end} · 暂无活跃记录',
  monthsShort: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
  weekdaysFull: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
  modelRankingTitle: '模型费用排行',
  compositionDonutTitle: '7 分类上下文汇总',
  topActivityTitle: '高频工具与命令',
  toolsTab: '工具',
  commandsTab: '命令',
  sessionListTitle: '会话列表（按根会话聚合）',
  searchSessions: '搜索会话标题、项目或模型…',
  sortRecent: '最近活跃',
  sortCost: '费用最高',
  sortTokens: 'Token 最多',
  sortContext: '上下文占用',
  groupByProject: '按项目分组',
  ungrouped: '未分组',
  subagentsCount: '个子 Agent',
  sessionDetailTitle: '会话与 Fleet 详情',
  openSessionDetail: '查看详情',
  backToSessions: '返回列表',

  settingsTitle: '计量与单价设置',
  sectionGeneral: '显示与汇率',
  currencyLabel: '默认币种',
  exchangeRateLabel: 'USD → CNY 汇率',
  languageLabel: '界面语言',
  defaultRangeLabel: '默认时间范围',
  rangeRememberLast: '跟随上次查看',
  rememberedRangeHint: '当前已记忆：{range}',
  defaultHeatmapLabel: '热力图默认视野',
  sectionBudgets: '全局预算阈值（USD）',
  dailyBudgetUsd: '每日预算 ($)',
  monthlyBudgetUsd: '每月预算 ($)',
  sectionPricing: '模型参考单价（USD / 1M Tokens）',
  pricingNote: '支持修改长上下文 (>200K) 阶梯价与缓存命中折扣，保存后立即重算。',
  modelPattern: '模型前缀/名称',
  contextWindow: '窗口',
  inputRate: '输入 ≤200K',
  inputOver200kRate: '输入 >200K',
  cacheReadRate: '缓存读取',
  outputRate: '输出 ≤200K',
  outputOver200kRate: '输出 >200K',
  addCustomModel: '添加自定义模型',
  modelPatternPlaceholder: '例如 custom-model-*',
  removeModel: '删除',
  sectionAliases: '项目显示别名',
  aliasesNote: '将 projectId 或工作区路径映射为易读名称。',
  projectKeyPlaceholder: 'projectId 或原始路径',
  projectAliasPlaceholder: '自定义显示名称',
  addAlias: '添加别名',

  justNow: '刚刚',
  minutesAgo: '{n} 分钟前',
  hoursAgo: '{n} 小时前',
  daysAgo: '{n} 天前',
  weekdaysShort: ['一', '二', '三', '四', '五', '六', '日'],
};

const en: Dictionary = {
  appTitle: 'Context & Cost',
  insightsTitle: 'Global Context & Cost Insights',
  live: 'Live',
  refresh: 'Refresh',
  refreshing: 'Refreshing',
  settings: 'Settings',
  close: 'Close',
  save: 'Save changes',
  saving: 'Saving…',
  saved: 'Saved',
  cancel: 'Cancel',
  reset: 'Reset defaults',
  copy: 'Copy',
  copied: 'Copied',
  exportJson: 'Export JSON',
  exportCsv: 'Export CSV',
  loading: 'Loading telemetry…',
  noData: 'No data yet',
  noSessionTitle: 'No active conversation log found',
  noSessionDesc: 'Send a message or switch to an active Antigravity conversation to stream context and cost metrics.',
  recentSessionsTitle: 'Recent Sessions',
  viewingHistorical: 'Viewing historical session',
  returnToActive: 'Follow active session',
  followActiveOption: 'Follow active conversation',
  switchSessionLabel: 'Switch session',
  errorTitle: 'Unable to load telemetry',
  retry: 'Retry',

  categories: {
    baseline: 'Baseline',
    user: 'User',
    thinking: 'Thinking',
    assistant: 'Assistant',
    toolCalls: 'Tool Calls',
    toolResults: 'Tool Results',
    system: 'System / Compaction',
  },
  categoryShort: {
    baseline: 'Base',
    user: 'User',
    thinking: 'Think',
    assistant: 'Reply',
    toolCalls: 'Calls',
    toolResults: 'Results',
    system: 'System',
  },

  activeContext: 'Active Context',
  sessionCost: 'Session Cost',
  todayGlobalCost: 'Today (Global)',
  cacheHitRate: 'Cache Hit',
  cacheSavings: 'Cache Saved',
  compactions: 'compactions',
  estimatedAlignedTip: 'Category shares are estimated (CJK & code aware) and reconciled to exact measured prompt tokens.',
  estimatedAlignedBadge: 'Estimated split · Reconciled to measured total',

  tabContext: 'Context & Timeline',
  tabBrowser: 'Browser & Activity',
  tabCostFleet: 'Cost & Fleet',

  contextComposition: '7-Category Context Breakdown',
  contextTimeline: 'Context Timeline',
  byStep: 'Step',
  byTurn: 'Turn',
  modeTotal: 'Total',
  modeDelta: 'Delta',
  flagCompaction: 'Compaction',
  flagError: 'Error',
  flagModelSwitch: 'Model switch',
  flagSubagent: 'Subagent',
  clickBarToInspect: 'Click any bar to inspect that step in Browser',
  timingBreakdown: 'Timing Breakdown',
  modelTime: 'Model Inference',
  toolTime: 'Tool Execution',
  avgModelLatency: 'Avg Model',
  avgToolLatency: 'Avg Tool',
  turnsUnit: 'turns',
  stepsUnit: 'steps',
  callsUnit: 'calls',

  scopeActive: 'Active Window',
  scopeStep: 'Step Snapshot',
  scopeAll: 'Full History',
  activeAlignedNote: 'Only items after the latest compaction, reconciling 1:1 with the Tab 1 occupancy bar',
  stepSnapshotNote: 'Context snapshot sent to the model at this step (including pre-compaction steps)',
  allHistoryNote: 'All entries from Step 0 to present across compactions',
  sortBySize: 'By size',
  sortByOrder: 'By order',
  searchPlaceholder: 'Filter steps, tools, or snippets…',
  allKinds: 'All kinds',
  itemsCount: 'items',
  stepLabel: 'Step',
  turnLabel: 'Turn',
  viewFormatted: 'Formatted',
  viewRaw: 'Raw JSON',
  loadingStep: 'Reading step directly by byte offset…',
  truncatedNotice: 'Content exceeded viewer limit and was safely truncated',
  fileActivity: 'File Activity',
  commandActivity: 'Command Runs',
  noFileActivity: 'No file operations recorded yet',
  noCommandActivity: 'No command executions recorded yet',
  openInPane: 'Open file in side pane',
  exitCode: 'Exit',

  globalBudgets: 'Global Daily & Monthly Budgets',
  dailyBudget: 'Daily Budget',
  monthlyBudget: 'Monthly Budget',
  editBudgets: 'Edit budgets',
  costByTurn: 'Cost Breakdown by Turn',
  costByModel: 'Summary by Model',
  turnColumn: 'Turn / Step',
  uncachedInput: 'Uncached In',
  cacheRead: 'Cache Read',
  outputTokens: 'Output',
  costColumn: 'Cost',
  savedColumn: 'Saved',
  over200kBadge: '>200K tier',
  fleetTree: 'Fleet Family Tree',
  fleetRollupTotal: 'Fleet Rollup',
  fleetSelf: 'Own',
  fleetSubtree: 'Rollup',
  fleetMembersTitle: 'Agent Fleet Members',
  fleetRootLabel: 'Root',
  fleetSubagentsLabel: 'Subagents',
  fleetAgentsTotal: '{n} agents total',
  fleetCostSplit: 'Cost split (Root vs Subagents)',
  inspectingMember: 'Inspecting member',
  backToRoot: 'Back to root',
  jumpToConversation: 'Open chat',
  currentBadge: 'Current',
  subagentBadge: 'Subagent',
  noFleetChildren: 'Standalone conversation with no child agents or swarm workers',

  rangeToday: 'Today',
  range7d: '7D',
  range30d: '30D',
  rangeAll: 'All',
  filteredByDate: 'Filtered by date',
  clearDateFilter: 'Clear date filter',
  kpiTotalCost: 'Total Equiv. Cost',
  kpiTotalTokens: 'Total Tokens',
  kpiAvgCacheHit: 'Avg Cache Hit',
  kpiActiveSessions: 'Root Sessions',
  kpiToolsAndCmds: 'Tools & Commands',
  dailyTrendTitle: 'Daily Cost & Token Trend',
  metricBoth: 'Both',
  metricCost: 'Cost',
  metricTokens: 'Tokens',
  heatmapTitle: 'Activity Heatmap',
  heatmapHint: 'Click any day cell to cross-filter KPIs and sessions',
  heatmapLess: 'Less',
  heatmapMore: 'More',
  heatmapRangeAuto: 'Auto',
  heatmapRange3m: '3M',
  heatmapRange6m: '6M',
  heatmapRange1y: '1Y',
  heatmapSubtitleSpan: '{weeks}-week span · {start} ~ {end} · {days} active days',
  heatmapSubtitleEmpty: '{start} ~ {end} · No active days yet',
  monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  weekdaysFull: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  modelRankingTitle: 'Model Cost Ranking',
  compositionDonutTitle: '7-Category Composition',
  topActivityTitle: 'Top Tools & Commands',
  toolsTab: 'Tools',
  commandsTab: 'Commands',
  sessionListTitle: 'Sessions (Rolled Up by Root)',
  searchSessions: 'Search title, project, or model…',
  sortRecent: 'Most recent',
  sortCost: 'Highest cost',
  sortTokens: 'Most tokens',
  sortContext: 'Context %',
  groupByProject: 'Group by project',
  ungrouped: 'Ungrouped',
  subagentsCount: 'subagents',
  sessionDetailTitle: 'Session & Fleet Detail',
  openSessionDetail: 'Inspect',
  backToSessions: 'Back to list',

  settingsTitle: 'Metering & Pricing Settings',
  sectionGeneral: 'Display & Currency',
  currencyLabel: 'Default Currency',
  exchangeRateLabel: 'USD → CNY Rate',
  languageLabel: 'Language',
  defaultRangeLabel: 'Default Time Range',
  rangeRememberLast: 'Remember last viewed',
  rememberedRangeHint: 'Currently remembered: {range}',
  defaultHeatmapLabel: 'Default Heatmap Span',
  sectionBudgets: 'Global Budgets (USD)',
  dailyBudgetUsd: 'Daily Budget ($)',
  monthlyBudgetUsd: 'Monthly Budget ($)',
  sectionPricing: 'Model Pricing Table (USD / 1M Tokens)',
  pricingNote: 'Customize >200K tiered rates and cache discounts. Totals recalculate immediately on save.',
  modelPattern: 'Model Pattern',
  contextWindow: 'Window',
  inputRate: 'In ≤200K',
  inputOver200kRate: 'In >200K',
  cacheReadRate: 'Cache Read',
  outputRate: 'Out ≤200K',
  outputOver200kRate: 'Out >200K',
  addCustomModel: 'Add custom model',
  modelPatternPlaceholder: 'e.g. custom-model-*',
  removeModel: 'Remove',
  sectionAliases: 'Project Display Aliases',
  aliasesNote: 'Override raw projectId or workspace folder paths with readable names.',
  projectKeyPlaceholder: 'projectId or raw path',
  projectAliasPlaceholder: 'Display name',
  addAlias: 'Add alias',

  justNow: 'Just now',
  minutesAgo: '{n}m ago',
  hoursAgo: '{n}h ago',
  daysAgo: '{n}d ago',
  weekdaysShort: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
};

export const DICTIONARIES: Record<LanguageCode, Dictionary> = { zh, en };

export function getDict(lang: LanguageCode): Dictionary {
  return DICTIONARIES[lang] ?? zh;
}
