import React from 'react';
import { formatDuration } from '../format';
import { getDict } from '../i18n';
import { ExternalIcon, FileIcon, TerminalIcon } from '../icons';
import type { CommandActivityItem, FileActivityItem, LanguageCode } from '../types';
import { Card } from './Card';

interface ActivityCardsProps {
  files: FileActivityItem[];
  commands: CommandActivityItem[];
  lang: LanguageCode;
  onOpenFile?: (filePath: string) => void;
}

function shortPath(p: string): string {
  const norm = p.replace(/\\/g, '/');
  const parts = norm.split('/').filter(Boolean);
  if (parts.length <= 3) return norm;
  return `…/${parts.slice(-3).join('/')}`;
}

export const ActivityCards: React.FC<ActivityCardsProps> = ({
  files,
  commands,
  lang,
  onOpenFile,
}) => {
  const dict = getDict(lang);

  return (
    <div className="agy-activity-grid">
      <Card
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <FileIcon size={15} />
            {dict.fileActivity}
          </span>
        }
        actions={<span className="agy-badge tabular">{files.length}</span>}
        testId="file-activity-card"
      >
        {files.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--agy-fg-muted)' }}>{dict.noFileActivity}</div>
        ) : (
          <div className="agy-list-rows">
            {files.slice(0, 20).map((f) => (
              <div key={f.path} className="agy-list-row" title={f.path}>
                <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                  <div className="mono truncate" style={{ fontSize: 12, color: 'var(--agy-fg)' }}>
                    {shortPath(f.path)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  {f.reads > 0 && (
                    <span className="agy-op-pill agy-op-r tabular">R {f.reads}</span>
                  )}
                  {f.writes > 0 && (
                    <span className="agy-op-pill agy-op-w tabular">W {f.writes}</span>
                  )}
                  {f.edits > 0 && (
                    <span className="agy-op-pill agy-op-e tabular">E {f.edits}</span>
                  )}
                  {onOpenFile && (
                    <button
                      type="button"
                      className="agy-btn agy-btn-ghost agy-btn-icon agy-btn-sm"
                      title={dict.openInPane}
                      onClick={() => onOpenFile(f.path)}
                    >
                      <ExternalIcon size={12} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <TerminalIcon size={15} />
            {dict.commandActivity}
          </span>
        }
        actions={<span className="agy-badge tabular">{commands.length}</span>}
        testId="command-activity-card"
      >
        {commands.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--agy-fg-muted)' }}>
            {dict.noCommandActivity}
          </div>
        ) : (
          <div className="agy-list-rows">
            {commands.slice(0, 20).map((c, idx) => (
              <div key={`${c.stepIndex}-${idx}`} className="agy-list-row" title={c.command}>
                <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                  <div className="mono truncate" style={{ fontSize: 12, color: 'var(--agy-fg)' }}>
                    {c.command}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {c.durationMs !== null && (
                    <span className="tabular" style={{ fontSize: 11.5, color: 'var(--agy-fg-muted)' }}>
                      {formatDuration(c.durationMs)}
                    </span>
                  )}
                  {c.exitCode !== null ? (
                    <span
                      className={`agy-badge tabular ${
                        c.exitCode === 0 ? 'agy-badge-ok' : 'agy-badge-danger'
                      }`}
                    >
                      {dict.exitCode} {c.exitCode}
                    </span>
                  ) : (
                    <span className="agy-badge">#{c.stepIndex}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
