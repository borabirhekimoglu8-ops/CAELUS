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
        background: 'rgba(3, 10, 14, 0.94)',
        backdropFilter: 'blur(10px)',
        border: '1px solid rgba(229, 206, 159, 0.45)',
        borderRadius: '12px',
        padding: '10px 14px',
        boxShadow: '0 20px 52px rgba(0, 0, 0, 0.72)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
          <Film size={14} color="#E5CE9F" />
          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#E5CE9F',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {chapter.titleByLocale[locale]}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
          <span
            style={{
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: '10.5px',
              color: '#B4996F',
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
              gap: '4px',
              background: '#0C539B',
              color: '#E5CE9F',
              border: 'none',
              borderRadius: '6px',
              padding: '4px 8px',
              fontSize: '10.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {paused ? <Play size={11} /> : <Pause size={11} />}
            <span>{paused ? t('wave2.demoResume') : t('wave2.demoPause')}</span>
          </button>
          <button
            type="button"
            data-testid="guided-demo-next-btn"
            onClick={onNextChapter}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: '#07131C',
              color: '#E5CE9F',
              border: '1px solid rgba(180, 153, 111, 0.35)',
              borderRadius: '6px',
              padding: '4px 8px',
              fontSize: '10.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <SkipForward size={11} />
            <span>{t('wave2.demoNext')}</span>
          </button>
          <button
            type="button"
            data-testid="guided-demo-stop-btn"
            onClick={onStop}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: 'rgba(185, 51, 28, 0.85)',
              color: '#E5CE9F',
              border: 'none',
              borderRadius: '6px',
              padding: '4px 8px',
              fontSize: '10.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Square size={10} />
            <span>{t('wave2.demoStop')}</span>
          </button>
        </div>
      </div>

      <div style={{ fontSize: '11.5px', color: '#CFCFCF', marginTop: '6px', lineHeight: 1.42 }}>
        {chapter.narrationByLocale[locale]}
      </div>

      <div
        style={{
          marginTop: '8px',
          height: '4px',
          borderRadius: '999px',
          background: 'rgba(180, 153, 111, 0.2)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            background: 'linear-gradient(90deg, #0C539B, #E5CE9F)',
            transition: 'width 250ms linear',
          }}
        />
      </div>
    </aside>
  );
};
