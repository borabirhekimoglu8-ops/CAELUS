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
      aria-label="Proaktif Koridor İzleme Uyarısı"
      style={{
        position: 'fixed',
        top: `${topOffsetPx}px`,
        right: '16px',
        width: '356px',
        maxWidth: 'calc(100vw - 80px)',
        zIndex: 42,
        background: 'rgba(6, 16, 24, 0.94)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(180, 153, 111, 0.32)',
        borderLeft: `4px solid ${accentColor}`,
        borderRadius: '11px',
        padding: '10px 12px',
        boxShadow: '0 14px 32px rgba(0, 0, 0, 0.56)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {renderIcon()}
          <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#B4996F' }}>
            {t('watchlist.header')} • {localizedKind.toUpperCase()}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <span style={{ fontSize: '10px', color: '#ACACAC', fontFamily: 'JetBrains Mono, monospace' }}>
            {current.corridorCode} • {(activeIndex % activeAlerts.length) + 1}/{activeAlerts.length}
          </span>
          <button
            type="button"
            data-testid="watchlist-dismiss-btn"
            onClick={() => {
              onDismissCurrent(current.id);
              onCloseCard?.();
            }}
            aria-label="Uyarıyı kapat"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#ACACAC',
              cursor: 'pointer',
              padding: '1px',
            }}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div style={{ fontSize: '12px', fontWeight: 700, color: '#E5CE9F', marginTop: '5px', lineHeight: 1.35 }}>
        {current.titleTr}
      </div>

      <div style={{ fontSize: '11px', color: '#CFCFCF', marginTop: '3px', lineHeight: 1.4 }}>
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
            <span>Sonraki</span>
            <ChevronRight size={11} />
          </button>
        )}
      </div>
    </aside>
  );
};
