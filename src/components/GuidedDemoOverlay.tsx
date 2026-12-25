import React from 'react';
import { Pause, Play, SkipForward, Square, Film } from 'lucide-react';
import {
  formatDemoTimer,
  TOTAL_GUIDED_DEMO_DURATION_SEC,
  type GuidedDemoChapter,
} from '../automation/GuidedCinematicDemo';
import { useI18n } from '../i18n';

interface GuidedDemoOverlayProps {
  active: boolean;
  paused: boolean;
  elapsedSec: number;
  chapter: GuidedDemoChapter;
  onTogglePause: () => void;
  onNextChapter: () => void;
  onStop: () => void;
}

export const GuidedDemoOverlay: React.FC<GuidedDemoOverlayProps> = ({
  active,
  paused,
  elapsedSec,
  chapter,
  onTogglePause,
  onNextChapter,
  onStop,
}) => {
  const { locale, t } = useI18n();
  if (!active) return null;

  const pct = Math.min(100, Math.round((elapsedSec / TOTAL_GUIDED_DEMO_DURATION_SEC) * 100));

  return (
    <aside
      data-testid="guided-demo-hud"
      className="no-print"
      aria-label={t('wave2.demoBannerTitle')}
      style={{
        position: 'fixed',
        left: '50%',
        bottom: '16px',
        transform: 'translateX(-50%)',
        width: '680px',
        maxWidth: 'calc(100vw - 140px)',
        zIndex: 62,
        background: 'rgba(15, 25, 45, 0.90)',
        backdropFilter: 'blur(12px)',
        border: '1px solid var(--caelus-border-strong)',
        borderRadius: '0px',
        padding: '12px 16px',
        color: '#F1F5F9',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
          <Film size={16} color="#38BDF8" />
          <span
            style={{
              fontSize: '14px',
              fontWeight: 700,
              color: '#F1F5F9',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {chapter.titleByLocale[locale]}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, flexWrap: 'wrap' }}>
          <span
            className="caelus-mono-num"
            style={{
              fontSize: '14px',
              color: '#CBD5E1',
              marginRight: '4px',
            }}
          >
            {formatDemoTimer(elapsedSec)} / {formatDemoTimer(TOTAL_GUIDED_DEMO_DURATION_SEC)}
          </span>
          <button
            type="button"
            data-testid="guided-demo-pause-btn"
            onClick={onTogglePause}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              minHeight: '44px',
              background: '#e2c68e',
              color: '#0a1f30',
              border: '1px solid #e2c68e',
              borderRadius: '0px',
              padding: '0 14px',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {paused ? <Play size={14} /> : <Pause size={14} />}
            <span>{paused ? t('wave2.demoResume') : t('wave2.demoPause')}</span>
          </button>
          <button
            type="button"
            data-testid="guided-demo-next-btn"
            onClick={onNextChapter}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              minHeight: '44px',
              background: 'rgba(11, 20, 38, 0.92)',
              color: '#F1F5F9',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '0px',
              padding: '0 14px',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <SkipForward size={14} />
            <span>{t('wave2.demoNext')}</span>
          </button>
          <button
            type="button"
            data-testid="guided-demo-stop-btn"
            onClick={onStop}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              minHeight: '44px',
              background: 'rgba(239, 68, 68, 0.22)',
              color: '#FCA5A5',
              border: '1px solid rgba(248, 113, 113, 0.5)',
              borderRadius: '0px',
              padding: '0 14px',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Square size={12} />
            <span>{t('wave2.demoStop')}</span>
          </button>
        </div>
      </div>

      <div style={{ fontSize: '14px', color: '#E2E8F0', marginTop: '8px', lineHeight: 1.45 }}>
        {chapter.narrationByLocale[locale]}
      </div>

      <div
        style={{
          marginTop: '8px',
          height: '4px',
          borderRadius: '0px',
          background: 'rgba(148, 179, 214, 0.2)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            background: '#38BDF8',
            transition: 'width 250ms linear',
          }}
        />
      </div>
    </aside>
  );
};
