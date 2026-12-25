import React, { useEffect, useState } from 'react';
import { DEFAULT_PRICING_TABLE, DEFAULT_SETTINGS } from '../constants';
import { formatCost } from '../format';
import { getDict } from '../i18n';
import { CloseIcon, PlusIcon, TrashIcon } from '../icons';
import type {
  CurrencyCode,
  DefaultRangeSetting,
  HeatmapRange,
  InsightsRange,
  LanguageCode,
  ModelPriceRule,
  Settings,
} from '../types';

interface SettingsDrawerProps {
  open: boolean;
  settings: Settings;
  defaultPricing?: ModelPriceRule[];
  discoveredProjects?: Array<{ projectId: string; label: string; rawPath?: string }>;
  onClose: () => void;
  onSave: (next: Settings) => Promise<void>;
}

interface EditableModelRow extends ModelPriceRule {
  key: string;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  settings,
  defaultPricing,
  discoveredProjects = [],
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<Settings>(settings);
  const [rows, setRows] = useState<EditableModelRow[]>([]);
  const [newModelKey, setNewModelKey] = useState('');
  const [newAliasKey, setNewAliasKey] = useState('');
  const [newAliasVal, setNewAliasVal] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const dict = getDict(draft.language);

  useEffect(() => {
    if (!open) return;
    // Always anchor built-in baseline against immutable DEFAULT_PRICING_TABLE
    // so re-opening Settings never mistakes already-overridden server rows for defaults.
    const serverByPattern = new Map(
      (defaultPricing || []).map((r) => [r.pattern || r.label || '*', r]),
    );
    const merged: EditableModelRow[] = [];
    const seen = new Set<string>();

    for (const base of DEFAULT_PRICING_TABLE) {
      const key = base.pattern || base.label || '*';
      seen.add(key);
      const override = settings.customPrices?.[key];
      const serverRow = serverByPattern.get(key);
      const customWindow = settings.customContextWindows?.[key];
      merged.push({
        key,
        id: base.id,
        pattern: key,
        label: override?.label ?? base.label ?? key,
        contextWindow:
          customWindow ??
          override?.contextWindow ??
          (serverRow?.isOverridden ? serverRow.contextWindow : undefined) ??
          base.contextWindow ??
          200_000,
        inputPerM: override?.inputPerM ?? (serverRow?.isOverridden ? serverRow.inputPerM : base.inputPerM),
        inputLongPerM:
          override?.inputLongPerM ??
          (serverRow?.isOverridden ? serverRow.inputLongPerM : base.inputLongPerM),
        cacheReadPerM:
          override?.cacheReadPerM ??
          (serverRow?.isOverridden ? serverRow.cacheReadPerM : base.cacheReadPerM),
        outputPerM:
          override?.outputPerM ?? (serverRow?.isOverridden ? serverRow.outputPerM : base.outputPerM),
        outputLongPerM:
          override?.outputLongPerM ??
          (serverRow?.isOverridden ? serverRow.outputLongPerM : base.outputLongPerM),
        isBuiltIn: true,
        isOverridden: Boolean(override || serverRow?.isOverridden),
        isCustom: false,
      });
    }

    // Add any custom model rules from settings.customPrices
    for (const [key, rule] of Object.entries(settings.customPrices || {})) {
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({
        key,
        pattern: key,
        label: rule.label || key,
        contextWindow: settings.customContextWindows?.[key] ?? rule.contextWindow ?? 200_000,
        inputPerM: rule.inputPerM,
        inputLongPerM: rule.inputLongPerM,
        cacheReadPerM: rule.cacheReadPerM,
        outputPerM: rule.outputPerM,
        outputLongPerM: rule.outputLongPerM,
        isBuiltIn: false,
        isCustom: true,
      });
    }

    // Add any additional custom rows reported by server pricingTable if not already in customPrices
    for (const rule of defaultPricing || []) {
      const key = rule.pattern || rule.label || '*';
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({
        key,
        id: rule.id,
        pattern: key,
        label: rule.label || key,
        contextWindow: settings.customContextWindows?.[key] ?? rule.contextWindow ?? 200_000,
        inputPerM: rule.inputPerM,
        inputLongPerM: rule.inputLongPerM,
        cacheReadPerM: rule.cacheReadPerM,
        outputPerM: rule.outputPerM,
        outputLongPerM: rule.outputLongPerM,
        isBuiltIn: Boolean(rule.isBuiltIn),
        isOverridden: Boolean(rule.isOverridden),
        isCustom: Boolean(rule.isCustom || !rule.isBuiltIn),
      });
    }

    setDraft({
      ...DEFAULT_SETTINGS,
      ...settings,
      customPrices: { ...(settings.customPrices || {}) },
      customContextWindows: { ...(settings.customContextWindows || {}) },
      projectAliases: { ...(settings.projectAliases || {}) },
    });
    setRows(merged);
    setSavedNotice(false);
  }, [open, settings, defaultPricing]);

  if (!open) return null;

  const updateRowNum = (key: string, field: keyof ModelPriceRule, value: string) => {
    const num = Number(value);
    setRows((prev) =>
      prev.map((r) =>
        r.key === key ? { ...r, [field]: Number.isFinite(num) && num >= 0 ? num : 0 } : r,
      ),
    );
  };

  const handleAddModel = () => {
    const key = newModelKey.trim();
    if (!key) return;
    if (rows.some((r) => r.key === key)) return;
    setRows((prev) => [
      ...prev,
      {
        key,
        pattern: key,
        label: key,
        contextWindow: 200_000,
        inputPerM: 1.0,
        inputLongPerM: 2.0,
        cacheReadPerM: 0.1,
        outputPerM: 5.0,
        outputLongPerM: 7.5,
        isCustom: true,
      },
    ]);
    setNewModelKey('');
  };

  const handleRemoveModel = (key: string) => {
    setRows((prev) => prev.filter((r) => r.key !== key));
  };

  const handleAddAlias = () => {
    const k = newAliasKey.trim();
    const v = newAliasVal.trim();
    if (!k || !v) return;
    setDraft((prev) => ({
      ...prev,
      projectAliases: { ...prev.projectAliases, [k]: v },
    }));
    setNewAliasKey('');
    setNewAliasVal('');
  };

  const handleRemoveAlias = (k: string) => {
    setDraft((prev) => {
      const next = { ...prev.projectAliases };
      delete next[k];
      return { ...prev, projectAliases: next };
    });
  };

  const handleReset = () => {
    setDraft({
      ...DEFAULT_SETTINGS,
      customPrices: {},
      customContextWindows: {},
      projectAliases: {},
    });
    setRows(
      DEFAULT_PRICING_TABLE.map((rule) => ({
        ...rule,
        key: rule.pattern || rule.label || '*',
        isBuiltIn: true,
        isOverridden: false,
        isCustom: false,
      })),
    );
  };

  const handleSubmit = async () => {
    setSaving(true);
    try {
      // Diff strictly against immutable DEFAULT_PRICING_TABLE so prior overrides are preserved!
      const defaultMap = new Map(
        DEFAULT_PRICING_TABLE.map((r) => [r.pattern || r.label || '*', r]),
      );
      const customPrices: Record<string, ModelPriceRule> = {};
      const customContextWindows: Record<string, number> = {};

      for (const r of rows) {
        const base = defaultMap.get(r.key);
        const changedPrice =
          !base ||
          r.isCustom ||
          r.inputPerM !== base.inputPerM ||
          r.inputLongPerM !== base.inputLongPerM ||
          r.cacheReadPerM !== base.cacheReadPerM ||
          r.outputPerM !== base.outputPerM ||
          r.outputLongPerM !== base.outputLongPerM;
        if (changedPrice) {
          customPrices[r.key] = {
            pattern: r.key,
            label: r.label,
            contextWindow: r.contextWindow,
            inputPerM: r.inputPerM,
            inputLongPerM: r.inputLongPerM,
            cacheReadPerM: r.cacheReadPerM,
            outputPerM: r.outputPerM,
            outputLongPerM: r.outputLongPerM,
            isCustom: !base,
          };
        }
        if (r.contextWindow && (!base || r.contextWindow !== base.contextWindow)) {
          customContextWindows[r.key] = r.contextWindow;
        }
      }

      const payload: Settings = {
        ...draft,
        usdToCny: Math.max(0.01, Number(draft.usdToCny) || 7.25),
        dailyBudgetUsd: Math.max(0, Number(draft.dailyBudgetUsd) || 0),
        monthlyBudgetUsd: Math.max(0, Number(draft.monthlyBudgetUsd) || 0),
        customPrices,
        customContextWindows,
      };
      await onSave(payload);
      setSavedNotice(true);
      setTimeout(() => {
        setSavedNotice(false);
        onClose();
      }, 350);
    } finally {
      setSaving(false);
    }
  };

  const rangeLabel = (r: InsightsRange): string =>
    r === 'today'
      ? dict.rangeToday
      : r === '7d'
        ? dict.range7d
        : r === '30d'
          ? dict.range30d
          : dict.rangeAll;

  return (
    <div
      className="agy-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={dict.settingsTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="settings-drawer"
    >
      <div className="agy-drawer-panel wide">
        <div className="agy-drawer-header">
          <h2 className="agy-card-title" style={{ fontSize: 16 }}>
            {dict.settingsTitle}
          </h2>
          <button
            type="button"
            className="agy-btn agy-btn-icon"
            onClick={onClose}
            aria-label={dict.close}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="agy-drawer-body">
          {/* General: Currency, Exchange Rate, Language */}
          <div className="agy-card">
            <h3 className="agy-card-title" style={{ marginBottom: 12 }}>
              {dict.sectionGeneral}
            </h3>
            <div className="agy-form-grid">
              <div className="agy-field">
                <label className="agy-field-label">{dict.currencyLabel}</label>
                <div className="agy-segmented">
                  <button
                    type="button"
                    className={`agy-segmented-btn ${draft.currency === 'USD' ? 'active' : ''}`}
                    onClick={() => setDraft((p) => ({ ...p, currency: 'USD' as CurrencyCode }))}
                  >
                    USD ($)
                  </button>
                  <button
                    type="button"
                    className={`agy-segmented-btn ${draft.currency === 'CNY' ? 'active' : ''}`}
                    onClick={() => setDraft((p) => ({ ...p, currency: 'CNY' as CurrencyCode }))}
                  >
                    CNY (¥)
                  </button>
                </div>
              </div>

              <div className="agy-field">
                <label className="agy-field-label">{dict.languageLabel}</label>
                <div className="agy-segmented">
                  <button
                    type="button"
                    className={`agy-segmented-btn ${draft.language === 'zh' ? 'active' : ''}`}
                    onClick={() => setDraft((p) => ({ ...p, language: 'zh' as LanguageCode }))}
                  >
                    简体中文
                  </button>
                  <button
                    type="button"
                    className={`agy-segmented-btn ${draft.language === 'en' ? 'active' : ''}`}
                    onClick={() => setDraft((p) => ({ ...p, language: 'en' as LanguageCode }))}
                  >
                    English
                  </button>
                </div>
              </div>

              <div className="agy-field">
                <label className="agy-field-label" htmlFor="agy-usd-cny">
                  {dict.exchangeRateLabel}
                </label>
                <input
                  id="agy-usd-cny"
                  type="number"
                  step="0.01"
                  min="0.1"
                  className="agy-input tabular"
                  value={draft.usdToCny}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, usdToCny: Number(e.target.value) || 0 }))
                  }
                  data-testid="settings-rate-input"
                />
              </div>

              <div className="agy-field">
                <label className="agy-field-label" htmlFor="agy-default-range">
                  {dict.defaultRangeLabel}
                </label>
                <select
                  id="agy-default-range"
                  className="agy-select"
                  value={draft.defaultRange}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      defaultRange: e.target.value as DefaultRangeSetting,
                    }))
                  }
                  data-testid="settings-default-range"
                >
                  <option value="last">{dict.rangeRememberLast}</option>
                  <option value="today">{dict.rangeToday}</option>
                  <option value="7d">{dict.range7d}</option>
                  <option value="30d">{dict.range30d}</option>
                  <option value="all">{dict.rangeAll}</option>
                </select>
                {draft.defaultRange === 'last' && (
                  <span
                    style={{ fontSize: 11.5, color: 'var(--agy-fg-muted)' }}
                    data-testid="settings-remembered-hint"
                  >
                    {dict.rememberedRangeHint.replace(
                      '{range}',
                      rangeLabel(draft.lastViewedRange),
                    )}
                  </span>
                )}
              </div>

              <div className="agy-field" style={{ gridColumn: '1 / -1' }}>
                <label className="agy-field-label">{dict.defaultHeatmapLabel}</label>
                <div className="agy-segmented" role="group" aria-label={dict.defaultHeatmapLabel}>
                  {(
                    [
                      ['auto', dict.heatmapRangeAuto],
                      ['3m', dict.heatmapRange3m],
                      ['6m', dict.heatmapRange6m],
                      ['1y', dict.heatmapRange1y],
                    ] as Array<[HeatmapRange, string]>
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      className={`agy-segmented-btn ${draft.heatmapRange === val ? 'active' : ''}`}
                      onClick={() => setDraft((p) => ({ ...p, heatmapRange: val }))}
                      data-testid={`settings-heatmap-range-${val}`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Budgets */}
          <div className="agy-card">
            <h3 className="agy-card-title" style={{ marginBottom: 12 }}>
              {dict.sectionBudgets}
            </h3>
            <div className="agy-form-grid">
              <div className="agy-field">
                <label className="agy-field-label" htmlFor="agy-daily-budget">
                  {dict.dailyBudgetUsd}
                </label>
                <input
                  id="agy-daily-budget"
                  type="number"
                  step="1"
                  min="0"
                  className="agy-input tabular"
                  value={draft.dailyBudgetUsd}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, dailyBudgetUsd: Number(e.target.value) || 0 }))
                  }
                  data-testid="settings-daily-budget"
                />
                <span style={{ fontSize: 11.5, color: 'var(--agy-fg-muted)' }} className="tabular">
                  ≈ {formatCost(draft.dailyBudgetUsd, 'CNY', draft.usdToCny)}
                </span>
              </div>

              <div className="agy-field">
                <label className="agy-field-label" htmlFor="agy-monthly-budget">
                  {dict.monthlyBudgetUsd}
                </label>
                <input
                  id="agy-monthly-budget"
                  type="number"
                  step="5"
                  min="0"
                  className="agy-input tabular"
                  value={draft.monthlyBudgetUsd}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, monthlyBudgetUsd: Number(e.target.value) || 0 }))
                  }
                  data-testid="settings-monthly-budget"
                />
                <span style={{ fontSize: 11.5, color: 'var(--agy-fg-muted)' }} className="tabular">
                  ≈ {formatCost(draft.monthlyBudgetUsd, 'CNY', draft.usdToCny)}
                </span>
              </div>
            </div>
          </div>

          {/* Pricing Table */}
          <div className="agy-card">
            <h3 className="agy-card-title">{dict.sectionPricing}</h3>
            <p className="agy-card-subtitle" style={{ marginBottom: 12 }}>
              {dict.pricingNote}
            </p>
            <div className="agy-table-scroll">
              <table className="agy-pricing-table">
                <thead>
                  <tr>
                    <th>{dict.modelPattern}</th>
                    <th>{dict.contextWindow}</th>
                    <th>{dict.inputRate}</th>
                    <th>{dict.inputOver200kRate}</th>
                    <th>{dict.cacheReadRate}</th>
                    <th>{dict.outputRate}</th>
                    <th>{dict.outputOver200kRate}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <div className="mono" style={{ fontWeight: 500, fontSize: 11.5 }}>
                          {row.key}
                        </div>
                      </td>
                      <td>
                        <input
                          type="number"
                          className="agy-pricing-input tabular"
                          style={{ width: 82 }}
                          value={row.contextWindow ?? 200_000}
                          onChange={(e) => updateRowNum(row.key, 'contextWindow', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.05"
                          className="agy-pricing-input tabular"
                          value={row.inputPerM}
                          onChange={(e) => updateRowNum(row.key, 'inputPerM', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.05"
                          className="agy-pricing-input tabular"
                          value={row.inputLongPerM}
                          onChange={(e) => updateRowNum(row.key, 'inputLongPerM', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          className="agy-pricing-input tabular"
                          value={row.cacheReadPerM}
                          onChange={(e) => updateRowNum(row.key, 'cacheReadPerM', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.1"
                          className="agy-pricing-input tabular"
                          value={row.outputPerM}
                          onChange={(e) => updateRowNum(row.key, 'outputPerM', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.1"
                          className="agy-pricing-input tabular"
                          value={row.outputLongPerM}
                          onChange={(e) => updateRowNum(row.key, 'outputLongPerM', e.target.value)}
                        />
                      </td>
                      <td>
                        {row.isCustom && (
                          <button
                            type="button"
                            className="agy-btn agy-btn-ghost agy-btn-icon agy-btn-danger"
                            onClick={() => handleRemoveModel(row.key)}
                            title={dict.removeModel}
                          >
                            <TrashIcon />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <input
                type="text"
                className="agy-input mono"
                style={{ flex: '1 1 200px' }}
                placeholder={dict.modelPatternPlaceholder}
                value={newModelKey}
                onChange={(e) => setNewModelKey(e.target.value)}
                data-testid="settings-new-model-input"
              />
              <button
                type="button"
                className="agy-btn"
                onClick={handleAddModel}
                data-testid="settings-add-model-btn"
              >
                <PlusIcon size={13} />
                {dict.addCustomModel}
              </button>
            </div>
          </div>

          {/* Project Aliases */}
          <div className="agy-card">
            <h3 className="agy-card-title">{dict.sectionAliases}</h3>
            <p className="agy-card-subtitle" style={{ marginBottom: 12 }}>
              {dict.aliasesNote}
            </p>

            {discoveredProjects.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                {discoveredProjects.slice(0, 8).map((p) => (
                  <button
                    key={p.projectId}
                    type="button"
                    className="agy-btn agy-btn-sm"
                    onClick={() => {
                      setNewAliasKey(p.projectId);
                      setNewAliasVal(draft.projectAliases[p.projectId] || p.label);
                    }}
                  >
                    + {p.label}
                  </button>
                ))}
              </div>
            )}

            <div className="agy-list-rows" style={{ marginBottom: 10 }}>
              {Object.entries(draft.projectAliases).map(([k, v]) => (
                <div key={k} className="agy-list-row">
                  <span className="mono truncate" style={{ flex: '1 1 140px' }}>
                    {k}
                  </span>
                  <span style={{ fontWeight: 600 }}>{v}</span>
                  <button
                    type="button"
                    className="agy-btn agy-btn-ghost agy-btn-icon agy-btn-danger"
                    onClick={() => handleRemoveAlias(k)}
                    aria-label={dict.removeModel}
                  >
                    <TrashIcon />
                  </button>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                type="text"
                className="agy-input mono"
                style={{ flex: '1 1 160px' }}
                placeholder={dict.projectKeyPlaceholder}
                value={newAliasKey}
                onChange={(e) => setNewAliasKey(e.target.value)}
              />
              <input
                type="text"
                className="agy-input"
                style={{ flex: '1 1 140px' }}
                placeholder={dict.projectAliasPlaceholder}
                value={newAliasVal}
                onChange={(e) => setNewAliasVal(e.target.value)}
              />
              <button type="button" className="agy-btn" onClick={handleAddAlias}>
                <PlusIcon size={13} />
                {dict.addAlias}
              </button>
            </div>
          </div>
        </div>

        <div className="agy-drawer-footer">
          <button type="button" className="agy-btn" onClick={handleReset}>
            {dict.reset}
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="agy-btn" onClick={onClose}>
              {dict.cancel}
            </button>
            <button
              type="button"
              className="agy-btn agy-btn-primary"
              disabled={saving}
              onClick={handleSubmit}
              data-testid="settings-save-btn"
            >
              {savedNotice ? dict.saved : saving ? dict.saving : dict.save}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
