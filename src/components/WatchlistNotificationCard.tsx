import React from 'react';
import { Bell, AlertTriangle, TrendingDown, Radio, ShieldAlert, ChevronRight, X } from 'lucide-react';
import type { Wave2WatchlistAlert } from '../automation/WatchlistAlertEngine';
import type { WatchlistAlert } from '../operations/watchlistEngine';
import { useI18n } from '../i18n';

export type AnyWatchlistAlert = Wave2WatchlistAlert | WatchlistAlert;

interface WatchlistNotificationCardProps {
  alerts: AnyWatchlistAlert[];
  activeIndex: number;
  visible: boolean;
  topOffsetPx?: number;
  onCycleNext: () => void;
  onInspectAlert: (alert: AnyWatchlistAlert) => void;
  onDismissCurrent: (id: string) => void;
  onCloseCard?: () => void;
}

export const WatchlistNotificationCard: React.FC<WatchlistNotificationCardProps> = ({
  alerts,
  activeIndex,
  visible,
  topOffsetPx = 64,
  onCycleNext,
  onInspectAlert,
  onDismissCurrent,
  onCloseCard,
}) => {
  const { t } = useI18n();
  const activeAlerts = alerts.filter((a) => !a.dismissed);
  if (!visible || activeAlerts.length === 0) return null;

  const current = activeAlerts[activeIndex % activeAlerts.length];

  const accentColor =
    current.severity === 'critical'
      ? '#B9331C'
      : current.severity === 'warning'
        ? '#B4996F'
        : '#0C539B';

  const renderIcon = () => {
    if (current.kind === 'storm_squall') return <AlertTriangle size={14} color="#FFB4A6" />;
    if (current.kind === 'sanctions_change') return <ShieldAlert size={14} color="#FFB4A6" />;
    if (current.kind === 'competitor_price_drop') return <TrendingDown size={14} color="#E5CE9F" />;
    return <Radio size={14} color="#E5CE9F" />;
  };

  const localizedKind =
    current.kind === 'competitor_price_drop'
      ? t('watchlist.priceDrop')
      : current.kind === 'new_ais_vessel'
        ? t('watchlist.newAis')
        : current.kind === 'sanctions_change'
          ? t('watchlist.sanctionsChange')
          : t('watchlist.stormSquall');

  return (
    <aside
      data-testid="watchlist-alert-card"
      className="no-print"
      aria-label={t('ui.proactiveAlertAria')}
      style={{
        position: 'fixed',
        top: `${topOffsetPx}px`,
        right: '16px',
        width: '356px',
        maxWidth: 'calc(100vw - 80px)',
        zIndex: 42,
        background: 'rgba(15, 25, 45, 0.90)',
        backdropFilter: 'blur(12px)',
        border: '1px solid var(--caelus-border-strong)',
        borderLeft: `4px solid ${accentColor}`,
        borderRadius: '6px',
        padding: '10px 12px',
        boxShadow: 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {renderIcon()}
          <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#38BDF8' }}>
            {t('watchlist.header')} • {localizedKind.toUpperCase()}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <span className="caelus-mono-num" style={{ fontSize: '10px', color: '#94A3B8' }}>
            {current.corridorCode} • {(activeIndex % activeAlerts.length) + 1}/{activeAlerts.length}
          </span>
          <button
            type="button"
            data-testid="watchlist-dismiss-btn"
            onClick={() => {
              onDismissCurrent(current.id);
              onCloseCard?.();
            }}
            aria-label={t('ui.dismissAlertAria')}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94A3B8',
              cursor: 'pointer',
              padding: '1px',
            }}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9', marginTop: '5px', lineHeight: 1.35 }}>
        {current.titleTr}
      </div>

      <div style={{ fontSize: '11px', color: '#CBD5E1', marginTop: '3px', lineHeight: 1.4 }}>
        {current.summaryTr}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginTop: '8px',
          gap: '8px',
        }}
      >
        <button
          type="button"
          data-testid="watchlist-inspect-btn"
          onClick={() => onInspectAlert(current)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            background: '#0C539B',
            color: '#E5CE9F',
            border: 'none',
            borderRadius: '6px',
            padding: '4px 9px',
            fontSize: '10.5px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Bell size={11} />
          <span>{current.recommendedActionTr}</span>
        </button>

        {activeAlerts.length > 1 && (
          <button
            type="button"
            data-testid="watchlist-next-btn"
            onClick={onCycleNext}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '2px',
              background: 'transparent',
              border: '1px solid rgba(180, 153, 111, 0.25)',
              borderRadius: '6px',
              padding: '3px 7px',
              color: '#ACACAC',
              fontSize: '10px',
              cursor: 'pointer',
            }}
          >
            <span>{t('ui.nextLabel')}</span>
            <ChevronRight size={11} />
          </button>
        )}
      </div>
    </aside>
  );
};
