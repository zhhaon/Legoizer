import { categoryLabel } from '@/i18n/display';
import { useLocale } from '@/i18n';
import type { ReactNode } from 'react';
import { hexAlpha } from '@/utils/ui';

export function cardWidth(title: string) { return Math.min(360, Math.max(228, Array.from(title).reduce((width, char) => width + (/[^\x00-\x7f]/.test(char) ? 12.5 : 7), 0) + 90)); }

/** Shared visual shell for configuration operators and their data-flow instances. */
export function NodeCard({ title, category, color, icon, status, actions, children, footer, compact = false, className = '' }: {
  title: string; category: string; color: string; icon: ReactNode; status?: ReactNode; actions?: ReactNode;
  children?: ReactNode; footer?: ReactNode; compact?: boolean; className?: string;
}) {
  useLocale();
  return <div className={`lego-node ${className}`} style={compact ? { width: 'max-content', minWidth: 180, maxWidth: 360 } : { width: cardWidth(title) }}>
    <div className="node-card-header rounded-t-xl px-3 py-2.5 border-b" style={{ background: hexAlpha(color, .09), borderColor: hexAlpha(color, .18) }}>
      <div className="node-card-icon icon-tile" style={{ background: color }}>{icon}</div>
      <div className="contents">
        <div className="node-card-title font-semibold text-[12.5px] leading-snug">{title}</div>
        <div className="node-card-subtitle text-[9.5px] uppercase tracking-wide break-words" style={{ color }}>{categoryLabel(category)}</div>
      </div>
      {(status || actions) && <div className="node-card-tools nodrag nopan">
        <div className="node-card-status">{status}</div>
        {actions}
      </div>}
    </div>
    <div className="px-3 py-2 text-[10px] leading-snug text-muted node-card-body">{children}</div>
    {footer}
  </div>;
}
