import React from 'react';
import type { VesselHullCategory } from '../contracts';
import { useI18n } from '../i18n';

interface VesselTypeSilhouetteProps {
  hullType: VesselHullCategory;
  imo?: string;
  name?: string;
  compact?: boolean;
}

/**
 * Institutional technical side-profile silhouette rendered when a dynamic IMO registry
 * entry has no cached local `IMO_<imo>.webp` photograph (zero fallback passenger-ship photos).
 */
export const VesselTypeSilhouette: React.FC<VesselTypeSilhouetteProps> = ({
  hullType,
  imo,
  name,
  compact = false,
}) => {
  const { t } = useI18n();
  const renderHullPath = () => {
    switch (hullType) {
      case 'container_ulcv':
        return (
          <g>
            {/* Hull & bulbous bow */}
            <path d="M 16 74 L 182 74 L 194 60 L 188 86 L 22 86 Z" fill="#1E3A5F" stroke="#38BDF8" strokeWidth="1" />
            {/* Container bays */}
            <rect x="30" y="54" width="26" height="20" fill="#334155" />
            <rect x="60" y="50" width="30" height="24" fill="#475569" />
            <rect x="94" y="48" width="34" height="26" fill="#334155" />
            <rect x="148" y="54" width="28" height="20" fill="#475569" />
            {/* Aft/mid-aft bridge tower */}
            <path d="M 130 74 L 130 32 L 145 32 L 145 74 Z" fill="#CBD5E1" stroke="#38BDF8" strokeWidth="1.2" />
            <rect x="132" y="36" width="11" height="4" fill="#0EA5E9" />
          </g>
        );
      case 'product_tanker':
        return (
          <g>
            <path d="M 18 72 L 180 72 L 192 62 L 184 86 L 24 86 Z" fill="#1E3A5F" stroke="#38BDF8" strokeWidth="1" />
            {/* Low flush cargo deck + manifold piping */}
            <line x1="64" y1="68" x2="174" y2="68" stroke="#94A3B8" strokeWidth="2.2" />
            <rect x="110" y="61" width="12" height="11" fill="#64748B" />
            {/* Aft accommodation block */}
            <path d="M 26 72 L 26 42 L 54 42 L 58 72 Z" fill="#CBD5E1" stroke="#38BDF8" strokeWidth="1.2" />
            <rect x="44" y="45" width="9" height="4" fill="#0EA5E9" />
            <path d="M 32 42 L 35 32 L 42 32 L 44 42 Z" fill="#F87171" />
          </g>
        );
      case 'lng_carrier':
        return (
          <g>
            <path d="M 16 74 L 182 74 L 194 60 L 186 86 L 22 86 Z" fill="#1E3A5F" stroke="#38BDF8" strokeWidth="1" />
            {/* Membrane/Moss spherical tanks */}
            <circle cx="80" cy="66" r="14" fill="#334155" stroke="#94A3B8" strokeWidth="1.4" />
            <circle cx="114" cy="66" r="14" fill="#334155" stroke="#94A3B8" strokeWidth="1.4" />
            <circle cx="148" cy="66" r="14" fill="#334155" stroke="#94A3B8" strokeWidth="1.4" />
            <path d="M 26 74 L 26 40 L 54 40 L 58 74 Z" fill="#CBD5E1" stroke="#38BDF8" strokeWidth="1.2" />
          </g>
        );
      case 'bulk_carrier':
        return (
          <g>
            <path d="M 16 72 L 182 72 L 194 60 L 186 86 L 22 86 Z" fill="#1E3A5F" stroke="#38BDF8" strokeWidth="1" />
            {/* Hatch coamings & deck cranes */}
            <rect x="64" y="65" width="24" height="7" fill="#64748B" />
            <rect x="96" y="65" width="24" height="7" fill="#64748B" />
            <rect x="128" y="65" width="24" height="7" fill="#64748B" />
            <line x1="92" y1="72" x2="92" y2="46" stroke="#94A3B8" strokeWidth="2" />
            <line x1="92" y1="48" x2="112" y2="58" stroke="#94A3B8" strokeWidth="1.5" />
            <line x1="124" y1="72" x2="124" y2="46" stroke="#94A3B8" strokeWidth="2" />
            <line x1="124" y1="48" x2="144" y2="58" stroke="#94A3B8" strokeWidth="1.5" />
            <path d="M 24 72 L 24 42 L 52 42 L 56 72 Z" fill="#CBD5E1" stroke="#38BDF8" strokeWidth="1.2" />
          </g>
        );
      case 'catamaran_hsc':
        return (
          <g>
            <path d="M 20 74 L 166 72 L 192 64 L 182 84 L 26 84 Z" fill="#1E3A5F" stroke="#38BDF8" strokeWidth="1" />
            <path d="M 32 74 L 46 54 L 154 54 L 172 72 Z" fill="#CBD5E1" stroke="#38BDF8" strokeWidth="1.2" />
            <path d="M 64 54 L 78 40 L 138 40 L 148 54 Z" fill="#94A3B8" stroke="#38BDF8" strokeWidth="1.1" />
            <rect x="118" y="43" width="22" height="5" fill="#0EA5E9" />
          </g>
        );
      case 'monohull_ropax':
      default:
        return (
          <g>
            <path d="M 18 72 L 176 70 L 194 60 L 184 86 L 22 86 Z" fill="#1E3A5F" stroke="#38BDF8" strokeWidth="1" />
            <path d="M 26 72 L 34 46 L 160 46 L 172 70 Z" fill="#CBD5E1" stroke="#38BDF8" strokeWidth="1.2" />
            <path d="M 118 46 L 128 36 L 156 36 L 162 46 Z" fill="#94A3B8" stroke="#38BDF8" strokeWidth="1.1" />
            <path d="M 56 46 L 62 32 L 76 32 L 80 46 Z" fill="#F87171" />
          </g>
        );
    }
  };

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: '#0B1426',
        border: compact ? '1px solid rgba(148, 179, 214, 0.16)' : 'none',
        borderRadius: compact ? '6px' : 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <svg
        viewBox="0 0 210 105"
        width="100%"
        height="100%"
        role="img"
        aria-label={name ? `${name} technical silhouette` : 'Vessel technical silhouette'}
      >
        <line x1="8" y1="82" x2="202" y2="82" stroke="rgba(148, 179, 214, 0.35)" strokeWidth="1" strokeDasharray="4 3" />
        {renderHullPath()}
        {!compact && imo && (
          <text
            x="105"
            y="99"
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="8.5"
            fontFamily="JetBrains Mono, monospace"
          >
            {t('ui.techSilhouetteImo')} {imo}
          </text>
        )}
      </svg>
    </div>
  );
};
