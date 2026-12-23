import React from 'react';
import type { BridgeLightingMode } from '../theme/ecdisPalettes';
import { useI18n, pickLocaleText } from '../i18n';
import { PortholeEmblem } from './brand/PortholeEmblem';

export const CAELUS_LOGO_SVG_PATH = '/brand/caelus-logo.svg';

export const CAELUS_ECDIS_LOGO_SVG_PATHS: Record<BridgeLightingMode, string> = {
  day: '/brand/caelus-logo-day.svg',
  dusk: '/brand/caelus-logo-dusk.svg',
  night: '/brand/caelus-logo-night.svg',
};

export const CAELUS_REPORT_LETTERHEAD_SVG_PATH = '/brand/caelus-report-letterhead-dark.svg';
export const CAELUS_REPORT_LETTERHEAD_PRINT_SVG_PATH = '/brand/caelus-report-letterhead.svg';

interface CaelusBrandMarkProps {
  variant: 'header' | 'rail' | 'report';
  lightingMode?: BridgeLightingMode;
  subtitleTr?: string;
  onClick?: () => void;
}

/**
 * Tekil CAELUS Marka Bileşeni:
 * Ana Ekran üst çubuğuna, 56px sol dikey ikon çubuğunun tepesine (ECDIS Gündüz/Alacakaranlık/Gece
 * varyantlarıyla uyumlu) ve yönetici rapor antetine tek merkezden bağlanır.
 */
export const CaelusBrandMark: React.FC<CaelusBrandMarkProps> = ({
  variant,
  lightingMode,
  subtitleTr,
  onClick,
}) => {
  const { locale, t } = useI18n();
  const resolvedSubtitle =
    subtitleTr ??
    pickLocaleText(
      {
        tr: 'Küresel Denizcilik Karar, Rota ve Filo Fizibilite Sistemi',
        en: 'Global Maritime Decision, Routing & Fleet Feasibility System',
        el: 'Παγκόσμιο Ναυτιλιακό Σύστημα Αποφάσεων, Δρομολόγησης & Στόλου',
        fr: 'Système Mondial de Décision, Routage & Faisabilité de Flotte',
      },
      locale
    );
  const activeLogoSrc = lightingMode
    ? CAELUS_ECDIS_LOGO_SVG_PATHS[lightingMode]
    : CAELUS_LOGO_SVG_PATH;

  if (variant === 'rail') {
    const isNight = lightingMode === 'night';
    return (
      <button
        type="button"
        data-testid="caelus-rail-brand"
        onClick={onClick}
        title={t('ui.backToCaelusHome')}
        aria-label={t('ui.backToCaelusHome')}
        style={{
          width: '38px',
          height: '38px',
          padding: '2px',
          borderRadius: '0px',
          border: isNight
            ? '1px solid rgba(248, 113, 113, 0.55)'
            : '1px solid rgba(56, 189, 248, 0.40)',
          background: isNight ? '#120807' : 'rgba(15, 25, 45, 0.85)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
        }}
      >
        {lightingMode ? (
          <img
            src={activeLogoSrc}
            alt="CAELUS"
            width={32}
            height={32}
            style={{ display: 'block' }}
          />
        ) : (
          <PortholeEmblem size={32} testId="caelus-rail-porthole" />
        )}
      </button>
    );
  }

  if (variant === 'report') {
    return (
      <div
        data-testid="caelus-report-brand"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <img
          src={activeLogoSrc}
          alt="CAELUS"
          width={40}
          height={40}
          style={{ display: 'block', flexShrink: 0 }}
        />
        <div>
          <div
            style={{
              fontFamily: "'Cormorant Garamond', Georgia, serif",
              fontSize: '21px',
              fontWeight: 700,
              letterSpacing: '0.12em',
              color: '#F1F5F9',
              lineHeight: 1.05,
            }}
          >
            {t('ui.brandCaelus')}
          </div>
          <div style={{ fontSize: '12px', color: '#94A3B8' }}>{resolvedSubtitle}</div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="caelus-header-brand"
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '13px',
        cursor: onClick ? 'pointer' : 'default',
      }}
    >
      {lightingMode ? (
        <img
          src={activeLogoSrc}
          alt="CAELUS"
          width={34}
          height={34}
          style={{
            display: 'block',
            borderRadius: '0px',
            background: 'rgba(15, 25, 45, 0.88)',
            padding: '2px',
            border: '1px solid rgba(56, 189, 248, 0.35)',
          }}
        />
      ) : (
        <PortholeEmblem size={34} testId="caelus-header-porthole" />
      )}
      <div>
        <div
          style={{
            fontFamily: 'var(--font-sans)',
            fontSize: '15px',
            fontWeight: 700,
            letterSpacing: '0.16em',
            color: '#F1F5F9',
            lineHeight: 1.05,
          }}
        >
          {t('ui.brandCaelus')}
        </div>
        <div
          style={{
            fontSize: '12px',
            color: '#94A3B8',
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            marginTop: '2px',
          }}
        >
          {resolvedSubtitle}
        </div>
      </div>
    </div>
  );
};
