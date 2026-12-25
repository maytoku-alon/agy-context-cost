# AGY Context & Cost (`agy-context-meter`)

Real-time context observability and API-equivalent cost metering built natively for Antigravity.

## Native Entrypoints

1. **Right Side Pane (`Context & Cost`)** — Sidecar panel (`SIDECAR_UI_ENTRYPOINT_AUX_PANE`) that automatically follows the active conversation (with a recent-session switcher):
   - **Tab 1 · Context & Evolution**: Active context occupancy bar (`used / max · %`), unified 7-category stacked breakdown, interactive Step/Turn & Total/Delta Context Timeline with compaction/error flags, and Model vs Tool timing breakdown.
   - **Tab 2 · Browser & Activity**: Three-mode context browser (`Active Window` / `Step Snapshot #N` / `Full History`) with lazy O(1) on-demand full transcript loading, plus File Activity and Command Execution cards.
   - **Tab 3 · Cost & Fleet**: Expandable Turn → Step and per-model API-equivalent cost breakdown, cache hit savings, global Daily & Monthly budget bars, Fleet family tree with one-click conversation jump, and JSON/CSV export.
2. **Left Sidebar Full-Page View (`上下文与费用`)** — MCP App global entrypoint (`ui://agy-context-meter/insights.html`):
   - Cross-session KPIs (`Today / 7d / 30d / All`) with configurable default or automatic remember-last time range persistence.
   - Paired Daily Cost & Token trends and a GitHub-style Mon–Sun aligned 53-week Activity Heatmap with 0ms `Auto / 3M / 6M / 1Y` instant switching, resolution-aware fold/unfold layout, and date cross-filtering.
   - Model Cost Ranking, 7-Category Composition Donut, Top Tools & Commands, root-rolled-up Fleet Session List with inline expandable agent members & detail drawer, JSON/CSV export, and editable Pricing / Currency (`$` / `¥`) / Budget / Project Alias / Language (`简体中文` / `English`) settings.

## Privacy & Architecture

- Reads local Antigravity conversation transcripts and official `ConversationService` metadata only.
- Persists only numeric metrics, offsets, and user preferences under `${PLUGIN_DATA}`; raw conversation text is never cached to disk.
- Zero external CDN scripts, stylesheets, or fonts; single-file MCP App UI compliant with strict CSP.
