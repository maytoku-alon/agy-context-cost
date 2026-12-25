import React from 'react';

interface CardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
  testId?: string;
}

export const Card: React.FC<CardProps> = ({
  title,
  subtitle,
  actions,
  className = '',
  children,
  testId,
}) => (
  <section className={`agy-card ${className}`.trim()} data-testid={testId}>
    {(title || actions) && (
      <div className="agy-card-header">
        <div className="agy-card-title-group">
          <div style={{ minWidth: 0 }}>
            {title && <h2 className="agy-card-title">{title}</h2>}
            {subtitle && <p className="agy-card-subtitle">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="agy-topbar-actions">{actions}</div>}
      </div>
    )}
    {children}
  </section>
);

interface KpiCardProps {
  label: string;
  value: string;
  sub?: React.ReactNode;
  accent?: 'default' | 'ok' | 'warn' | 'danger';
  testId?: string;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  sub,
  accent = 'default',
  testId,
}) => {
  const accentColor =
    accent === 'ok'
      ? 'var(--agy-ok)'
      : accent === 'warn'
        ? 'var(--agy-warn)'
        : accent === 'danger'
          ? 'var(--agy-danger)'
          : 'var(--agy-fg)';

  return (
    <div className="agy-kpi-card" data-testid={testId}>
      <div className="agy-kpi-label">{label}</div>
      <div className="agy-kpi-value tabular" style={{ color: accentColor }}>
        {value}
      </div>
      {sub && <div className="agy-kpi-sub tabular">{sub}</div>}
    </div>
  );
};
