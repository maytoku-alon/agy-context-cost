import React, { useMemo, useState } from 'react';
import { CATEGORY_ORDER, categoryColor } from '../constants';
import {
  copyTextToClipboard,
  formatBytes,
  formatPercent,
  formatTokens,
} from '../format';
import { getDict } from '../i18n';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  SearchIcon,
} from '../icons';
import type {
  BrowserEntry,
  BrowserScope,
  BrowserViewData,
  CategoryKey,
  LanguageCode,
  StepContentResponse,
} from '../types';
import { Card } from './Card';

interface ContextBrowserProps {
  browser: BrowserViewData;
  scope: BrowserScope;
  selectedStepIndex: number | null;
  lang: LanguageCode;
  onScopeChange: (scope: BrowserScope, stepIndex?: number | null) => void;
  onLoadStep: (stepIndex: number) => Promise<StepContentResponse>;
}

export const ContextBrowser: React.FC<ContextBrowserProps> = ({
  browser,
  scope,
  selectedStepIndex,
  lang,
  onScopeChange,
  onLoadStep,
}) => {
  const dict = getDict(lang);
  const [sortBy, setSortBy] = useState<'size' | 'order'>('size');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<string>('all');
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({});
  const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null);
  const [stepCache, setStepCache] = useState<Record<number, StepContentResponse>>({});
  const [loadingStep, setLoadingStep] = useState<number | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'formatted' | 'raw'>('formatted');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const availableSteps = browser.availableSteps ?? [];
  const currentStep =
    selectedStepIndex ?? (availableSteps.length > 0 ? availableSteps[availableSteps.length - 1] : null);
  const currentStepPos = currentStep !== null ? availableSteps.indexOf(currentStep) : -1;

  const uniqueKinds = useMemo(() => {
    const set = new Set<string>();
    for (const e of browser.entries) {
      if (e.kind) set.add(e.kind);
    }
    return Array.from(set).sort();
  }, [browser.entries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return browser.entries.filter((entry) => {
      if (kindFilter !== 'all' && entry.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        entry.label.toLowerCase().includes(q) ||
        entry.snippet.toLowerCase().includes(q) ||
        (entry.toolName && entry.toolName.toLowerCase().includes(q)) ||
        String(entry.stepIndex).includes(q)
      );
    });
  }, [browser.entries, search, kindFilter]);

  const groupedByCategory = useMemo(() => {
    const map = new Map<CategoryKey, BrowserEntry[]>();
    for (const k of CATEGORY_ORDER) map.set(k, []);
    for (const entry of filteredEntries) {
      const list = map.get(entry.category);
      if (list) list.push(entry);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        sortBy === 'size' ? b.tokens - a.tokens || a.stepIndex - b.stepIndex : a.stepIndex - b.stepIndex,
      );
    }
    const order = [...CATEGORY_ORDER];
    if (sortBy === 'size') {
      order.sort((a, b) => {
        const ta = (browser.breakdown[a] || 0) || (map.get(a)?.reduce((s, e) => s + e.tokens, 0) ?? 0);
        const tb = (browser.breakdown[b] || 0) || (map.get(b)?.reduce((s, e) => s + e.tokens, 0) ?? 0);
        return tb - ta;
      });
    }
    return order.map((cat) => {
      const entries = map.get(cat) ?? [];
      const catTokens =
        search.trim() || kindFilter !== 'all'
          ? entries.reduce((s, e) => s + e.tokens, 0)
          : Math.max(browser.breakdown[cat] || 0, entries.reduce((s, e) => s + e.tokens, 0));
      return { category: cat, entries, tokens: catTokens };
    });
  }, [filteredEntries, browser.breakdown, sortBy, search, kindFilter]);

  const totalTokens = Math.max(
    1,
    browser.totalTokens ||
      CATEGORY_ORDER.reduce((sum, k) => sum + (browser.breakdown[k] || 0), 0),
  );

  const toggleCategory = (cat: CategoryKey) => {
    setOpenCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const handleExpandEntry = async (entry: BrowserEntry) => {
    if (expandedEntryId === entry.id) {
      setExpandedEntryId(null);
      return;
    }
    setExpandedEntryId(entry.id);
    setStepError(null);
    if (entry.stepIndex < 0 || entry.isSynthetic || entry.hasFullContent === false) return;
    if (stepCache[entry.stepIndex]) return;
    setLoadingStep(entry.stepIndex);
    try {
      const res = await onLoadStep(entry.stepIndex);
      setStepCache((prev) => ({ ...prev, [entry.stepIndex]: res }));
    } catch (err) {
      setStepError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingStep(null);
    }
  };

  const renderFormattedContent = (data: StepContentResponse): string => {
    if (data.parsed) {
      const parts: string[] = [];
      if (data.parsed.thinking) {
        parts.push(`[Thinking]\n${data.parsed.thinking}`);
      }
      if (data.parsed.content) {
        parts.push(`[Content]\n${data.parsed.content}`);
      }
      if (data.parsed.toolCalls && data.parsed.toolCalls.length > 0) {
        parts.push(
          `[Tool Calls]\n${data.parsed.toolCalls
            .map((tc) => `${tc.name}(${JSON.stringify(tc.args ?? {}, null, 2)})`)
            .join('\n\n')}`,
        );
      }
      if (data.parsed.error) {
        parts.push(`[Error]\n${data.parsed.error}`);
      }
      if (parts.length > 0) return parts.join('\n\n');
    }
    try {
      return JSON.stringify(JSON.parse(data.rawText), null, 2);
    } catch {
      return data.rawText;
    }
  };

  const handleCopy = async (entryId: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(entryId);
      setTimeout(() => setCopiedId((curr) => (curr === entryId ? null : curr)), 1600);
    }
  };

  const scopeNote =
    scope === 'active'
      ? dict.activeAlignedNote
      : scope === 'step'
        ? dict.stepSnapshotNote
        : dict.allHistoryNote;

  return (
    <Card
      title={dict.tabBrowser}
      subtitle={scopeNote}
      actions={
        <span className="agy-badge tabular">
          {formatTokens(browser.totalTokens)} tokens
        </span>
      }
      testId="context-browser-card"
    >
      <div className="agy-browser-controls">
        {/* 3-mode Scope Switcher */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div className="agy-segmented" role="tablist" aria-label="Browser scope">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'active'}
              className={`agy-segmented-btn ${scope === 'active' ? 'active' : ''}`}
              onClick={() => onScopeChange('active', null)}
              data-testid="scope-active"
            >
              {dict.scopeActive}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'step'}
              className={`agy-segmented-btn ${scope === 'step' ? 'active' : ''}`}
              onClick={() => onScopeChange('step', currentStep)}
              disabled={availableSteps.length === 0}
              data-testid="scope-step"
            >
              {dict.scopeStep}
              {scope === 'step' && currentStep !== null ? ` #${currentStep}` : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'all'}
              className={`agy-segmented-btn ${scope === 'all' ? 'active' : ''}`}
              onClick={() => onScopeChange('all', null)}
              data-testid="scope-all"
            >
              {dict.scopeAll}
            </button>
          </div>

          {scope === 'step' && availableSteps.length > 0 && (
            <div className="agy-step-stepper" data-testid="step-stepper">
              <button
                type="button"
                className="agy-btn agy-btn-icon agy-btn-sm"
                disabled={currentStepPos <= 0}
                onClick={() => {
                  if (currentStepPos > 0) {
                    onScopeChange('step', availableSteps[currentStepPos - 1]);
                  }
                }}
                aria-label="Previous step"
              >
                <ChevronLeftIcon size={13} />
              </button>
              <select
                className="agy-select tabular"
                style={{ height: 26, fontSize: 12 }}
                value={currentStep ?? ''}
                onChange={(e) => onScopeChange('step', Number(e.target.value))}
                aria-label="Select step"
              >
                {availableSteps.map((s) => {
                  const opt = browser.availableStepOptions?.find((o) => o.stepIndex === s);
                  const suffix = [
                    opt?.isCompaction ? dict.flagCompaction : null,
                    opt?.promptTokens != null ? formatTokens(opt.promptTokens) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <option key={s} value={s}>
                      #{s}
                      {suffix ? ` (${suffix})` : ''}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                className="agy-btn agy-btn-icon agy-btn-sm"
                disabled={currentStepPos < 0 || currentStepPos >= availableSteps.length - 1}
                onClick={() => {
                  if (currentStepPos >= 0 && currentStepPos < availableSteps.length - 1) {
                    onScopeChange('step', availableSteps[currentStepPos + 1]);
                  }
                }}
                aria-label="Next step"
              >
                <ChevronRightIcon size={13} />
              </button>
            </div>
          )}
        </div>

        {/* Search + Kind + Sort */}
        <div className="agy-browser-toolbar">
          <div className="agy-search-wrap">
            <SearchIcon size={14} />
            <input
              type="text"
              className="agy-input"
              placeholder={dict.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              data-testid="browser-search"
            />
          </div>

          <select
            className="agy-select"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
            aria-label="Filter by kind"
            data-testid="browser-kind-filter"
          >
            <option value="all">{dict.allKinds}</option>
            {uniqueKinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>

          <div className="agy-segmented">
            <button
              type="button"
              className={`agy-segmented-btn ${sortBy === 'size' ? 'active' : ''}`}
              onClick={() => setSortBy('size')}
            >
              {dict.sortBySize}
            </button>
            <button
              type="button"
              className={`agy-segmented-btn ${sortBy === 'order' ? 'active' : ''}`}
              onClick={() => setSortBy('order')}
            >
              {dict.sortByOrder}
            </button>
          </div>
        </div>

        {/* 7-Category Collapsible Accordions */}
        <div className="agy-accordion-list" data-testid="browser-accordions">
          {groupedByCategory.map(({ category, entries, tokens }) => {
            const isOpen = !!openCategories[category];
            const pct = (tokens / totalTokens) * 100;
            return (
              <div key={category} className="agy-accordion" data-testid={`accordion-${category}`}>
                <button
                  type="button"
                  className="agy-accordion-trigger"
                  aria-expanded={isOpen}
                  onClick={() => toggleCategory(category)}
                >
                  <span className="agy-accordion-left">
                    {isOpen ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
                    <span className="agy-swatch" style={{ backgroundColor: categoryColor(category) }} />
                    <span style={{ fontWeight: 600, fontSize: 13 }}>
                      {dict.categories[category]}
                    </span>
                    <span className="agy-badge tabular">
                      {entries.length} {dict.itemsCount}
                    </span>
                  </span>
                  <span className="agy-accordion-right tabular">
                    <span style={{ fontWeight: 600 }}>{formatTokens(tokens)}</span>
                    <span style={{ color: 'var(--agy-fg-muted)', width: 42, textAlign: 'right' }}>
                      {formatPercent(pct)}
                    </span>
                  </span>
                </button>

                {isOpen && (
                  <div className="agy-accordion-body">
                    {entries.length === 0 ? (
                      <div
                        style={{
                          padding: '12px 14px',
                          fontSize: 12,
                          color: 'var(--agy-fg-muted)',
                        }}
                      >
                        {category === 'baseline'
                          ? dict.estimatedAlignedTip
                          : dict.noData}
                      </div>
                    ) : (
                      entries.map((entry) => {
                        const isExpanded = expandedEntryId === entry.id;
                        const loaded = entry.stepIndex >= 0 ? stepCache[entry.stepIndex] : undefined;
                        const isLoading = loadingStep === entry.stepIndex && isExpanded;
                        const displayText = loaded
                          ? viewMode === 'raw'
                            ? loaded.rawText
                            : renderFormattedContent(loaded)
                          : entry.snippet;

                        return (
                          <div key={entry.id} className="agy-entry-row" data-testid={`entry-${entry.id}`}>
                            <button
                              type="button"
                              className="agy-entry-head"
                              onClick={() => handleExpandEntry(entry)}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  minWidth: 0,
                                  flexWrap: 'wrap',
                                }}
                              >
                                {entry.stepIndex >= 0 && (
                                  <span className="agy-badge mono tabular">
                                    #{entry.stepIndex}
                                  </span>
                                )}
                                <span style={{ fontWeight: 500, fontSize: 12.5 }}>
                                  {entry.label}
                                </span>
                                {entry.isCompaction && (
                                  <span className="agy-badge agy-badge-danger">
                                    {dict.flagCompaction}
                                  </span>
                                )}
                                {entry.isError && (
                                  <span className="agy-badge agy-badge-danger">
                                    {dict.flagError}
                                  </span>
                                )}
                              </div>
                              <span
                                className="tabular"
                                style={{
                                  fontWeight: 600,
                                  fontSize: 12,
                                  color: 'var(--agy-fg-secondary)',
                                  flexShrink: 0,
                                }}
                              >
                                {formatTokens(entry.tokens)}
                              </span>
                            </button>

                            {!isExpanded && entry.snippet && (
                              <div className="agy-entry-snippet">{entry.snippet}</div>
                            )}

                            {isExpanded && (
                              <div className="agy-step-viewer" data-testid={`step-viewer-${entry.stepIndex}`}>
                                <div className="agy-step-viewer-bar">
                                  <div className="agy-segmented">
                                    <button
                                      type="button"
                                      className={`agy-segmented-btn ${viewMode === 'formatted' ? 'active' : ''}`}
                                      onClick={() => setViewMode('formatted')}
                                    >
                                      {dict.viewFormatted}
                                    </button>
                                    <button
                                      type="button"
                                      className={`agy-segmented-btn ${viewMode === 'raw' ? 'active' : ''}`}
                                      onClick={() => setViewMode('raw')}
                                    >
                                      {dict.viewRaw}
                                    </button>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    {loaded && (
                                      <span
                                        className="tabular"
                                        style={{ fontSize: 11, color: 'var(--agy-fg-muted)' }}
                                      >
                                        {formatBytes(loaded.byteLength)}
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      className="agy-btn agy-btn-sm"
                                      onClick={() => handleCopy(entry.id, displayText)}
                                      data-testid="step-copy-btn"
                                    >
                                      {copiedId === entry.id ? (
                                        <>
                                          <CheckIcon size={12} />
                                          {dict.copied}
                                        </>
                                      ) : (
                                        <>
                                          <CopyIcon size={12} />
                                          {dict.copy}
                                        </>
                                      )}
                                    </button>
                                  </div>
                                </div>

                                {loaded?.truncated && (
                                  <div className="agy-badge agy-badge-warn">
                                    {dict.truncatedNotice}
                                  </div>
                                )}

                                {isLoading ? (
                                  <div style={{ fontSize: 12, color: 'var(--agy-fg-muted)' }}>
                                    {dict.loadingStep}
                                  </div>
                                ) : stepError && !loaded ? (
                                  <div style={{ fontSize: 12, color: 'var(--agy-danger)' }}>
                                    {stepError}
                                  </div>
                                ) : (
                                  <pre className="agy-code-block">{displayText || dict.noData}</pre>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
};
