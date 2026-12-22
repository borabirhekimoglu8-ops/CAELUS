import React from 'react';
import { Loader2 } from 'lucide-react';
import { useI18n, pickLocaleText } from '../i18n';
import { formatVesselMetric, type VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { VesselTypeSilhouette } from './VesselTypeSilhouette';
import { useAgentShipPhoto } from '../data/agentShipPhotoView';
import { readBrowserFeatureFlags } from '../domain/flags/featureFlags';

interface VesselTechnicalGaCardProps {
  vessel: VerifiedImoVessel;
  onTrigger3dBuild?: () => void;
  building3d?: boolean;
  compact?: boolean;
}

const CLASS_LABELS: Record<NonNullable<VerifiedImoVessel['classificationSociety']>, string> = {
  TURK_LOYDU: 'Turk Loydu (TL)',
  DNV: 'DNV Maritime',
  BUREAU_VERITAS: 'Bureau Veritas',
  LLOYDS_REGISTER: "Lloyd's Register",
  RINA: 'RINA Services',
};

/**
 * Kurumsal Swiss açık tema teknik Genel Yerleşim (GA) ve doğrulanmış IMO fotoğraf kartı.
 * Eksik teknik ölçüler için sahte sayı üretmez; kesin olarak `—` gösterir.
 */
export const VesselTechnicalGaCard: React.FC<VesselTechnicalGaCardProps> = ({
  vessel,
  onTrigger3dBuild,
  building3d = false,
  compact = false,
}) => {
  const { locale, t } = useI18n();
  const seaLayers = React.useMemo(() => readBrowserFeatureFlags().sea_layers, []);
  const agentPhoto = useAgentShipPhoto(vessel.imo, vessel.name, seaLayers && !vessel.photoUrl);
  const photoLabel = pickLocaleText({ tr: 'Fotoğraf', en: 'Photo', el: 'Φωτογραφία', fr: 'Photo' }, locale);
  const sourceLabel = pickLocaleText({ tr: 'kaynak', en: 'source', el: 'πηγή', fr: 'source' }, locale);
  const isCatamaran = vessel.hullType === 'catamaran_hsc';
  const loaStr = formatVesselMetric(vessel, vessel.loaMeters, 1, 'm');
  const beamStr = formatVesselMetric(vessel, vessel.beamMeters, 1, 'm');
  const draftStr = formatVesselMetric(vessel, vessel.draftMeters, 2, 'm');
  const gtStr = formatVesselMetric(vessel, vessel.grossTonnage, 0, 'GT');
  const speedStr = formatVesselMetric(vessel, vessel.serviceSpeedKnots, 1, 'kn');
  const paxUnit = pickLocaleText({ tr: 'Yolcu', en: 'Pax', el: 'Επιβάτες', fr: 'Pax' }, locale);
  const capStr =
    vessel.hasVerifiedParticulars === false
      ? '—'
      : vessel.teuCapacity && vessel.teuCapacity > 0
        ? `${vessel.teuCapacity} TEU`
        : vessel.paxCapacity > 0
          ? `${vessel.paxCapacity} ${paxUnit}`
          : '—';

  return (
    <div
      className="caelus-ga-card"
      style={{
        display: 'grid',
        gridTemplateColumns: compact ? '1fr' : 'minmax(300px, 1.05fr) minmax(360px, 1.35fr)',
        gap: '18px',
        background: 'rgba(15, 25, 45, 0.78)',
        backdropFilter: 'blur(12px)',
        border: '1px solid rgba(148, 179, 214, 0.16)',
        borderRadius: '8px',
        padding: compact ? '14px' : '20px',
        color: '#F1F5F9',
        boxShadow: 'none',
      }}
    >
      {/* Sol: Doğrulanmış IMO Gemi Fotoğrafı veya Teknik Silüet */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div
          style={{
            position: 'relative',
            borderRadius: '6px',
            overflow: 'hidden',
            border: '1px solid rgba(148, 179, 214, 0.22)',
            aspectRatio: '16 / 10',
            background: '#0B1426',
          }}
        >
          {vessel.photoUrl ? (
            <img
              src={vessel.photoUrl}
              alt={`${vessel.name} — IMO ${vessel.imo}`}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : agentPhoto ? (
            <img
              data-testid="vessel-agent-photo"
              src={agentPhoto.src}
              srcSet={agentPhoto.srcSet ?? undefined}
              sizes="(max-width: 700px) 100vw, 520px"
              alt={`${vessel.name} — IMO ${vessel.imo}`}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <div style={{ position: 'relative', width: '100%', height: '100%' }}>
              <VesselTypeSilhouette hullType={vessel.hullType} imo={vessel.imo} name={vessel.name} />
              {vessel.photoStatus === 'loading' && (
                <div
                  data-testid="vessel-photo-downloading"
                  style={{
                    position: 'absolute',
                    inset: 'auto 10px 10px 10px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '5px 10px',
                    borderRadius: '5px',
                    background: 'rgba(11, 20, 38, 0.90)',
                    border: '1px solid rgba(148, 179, 214, 0.22)',
                    color: '#F1F5F9',
                    fontSize: '12px',
                    fontWeight: 600,
                  }}
                >
                  <Loader2 size={12} className="caelus-spin" />
                  <span>{t('app.photoDownloading')}</span>
                </div>
              )}
              {vessel.photoStatus === 'silhouette' && (
                <div
                  data-testid="vessel-photo-silhouette-note"
                  style={{
                    position: 'absolute',
                    inset: 'auto 10px 10px 10px',
                    padding: '4px 9px',
                    borderRadius: '4px',
                    background: 'rgba(11, 20, 38, 0.90)',
                    border: '1px solid rgba(148, 179, 214, 0.22)',
                    color: '#CBD5E1',
                    fontSize: '12px',
                    fontWeight: 600,
                  }}
                >
                  {t('app.photoSilhouetteFallback')}
                </div>
              )}
            </div>
          )}
          <div
            className="caelus-mono-num"
            style={{
              position: 'absolute',
              top: '10px',
              left: '10px',
              background: 'rgba(9, 17, 33, 0.90)',
              border: '1px solid rgba(148, 179, 214, 0.22)',
              color: '#F1F5F9',
              padding: '3px 9px',
              borderRadius: '4px',
              fontSize: '12px',
              fontWeight: 600,
              letterSpacing: '0.04em',
            }}
          >
            {t('ui.labelImo')} {vessel.imo} · {vessel.flag}
          </div>
          {vessel.photoUrl && (
            <div
              style={{
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                padding: '6px 10px',
                background: 'rgba(9, 17, 33, 0.88)',
                borderTop: '1px solid rgba(148, 179, 214, 0.16)',
                fontSize: '12px',
                color: '#CBD5E1',
              }}
            >
              {vessel.photoAttribution} · {vessel.builder}
            </div>
          )}
          {!vessel.photoUrl && agentPhoto && (
            <div
              data-testid="vessel-agent-photo-credit"
              style={{
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                padding: '6px 10px',
                background: 'rgba(9, 17, 33, 0.88)',
                borderTop: '1px solid rgba(148, 179, 214, 0.16)',
                fontSize: '12px',
                color: '#CBD5E1',
              }}
            >
              {`${photoLabel}: ${agentPhoto.credit.replace(/^photo(: |, )?/, '')}`}
              {agentPhoto.pageUrl && (
                <>
                  {' · '}
                  <a href={agentPhoto.pageUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#7DD3FC' }}>
                    {sourceLabel}
                  </a>
                </>
              )}
            </div>
          )}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '8px',
            fontSize: '12px',
          }}
        >
          <div style={{ background: 'rgba(11, 20, 38, 0.78)', padding: '8px 10px', borderRadius: '6px', border: '1px solid rgba(148, 179, 214, 0.14)' }}>
            <div style={{ color: '#94A3B8', fontSize: '12px', fontWeight: 500 }}>{t('ui.loaFullLabel')}</div>
            <div className="caelus-mono-num" style={{ color: '#F1F5F9', fontWeight: 700, marginTop: '2px' }}>
              {loaStr}
            </div>
          </div>
          <div style={{ background: 'rgba(11, 20, 38, 0.78)', padding: '8px 10px', borderRadius: '6px', border: '1px solid rgba(148, 179, 214, 0.14)' }}>
            <div style={{ color: '#94A3B8', fontSize: '12px', fontWeight: 500 }}>{t('ui.beamDraftLabel')}</div>
            <div className="caelus-mono-num" style={{ color: '#F1F5F9', fontWeight: 600, marginTop: '2px' }}>
              {beamStr} / {draftStr}
            </div>
          </div>
          <div style={{ background: 'rgba(11, 20, 38, 0.78)', padding: '8px 10px', borderRadius: '6px', border: '1px solid rgba(148, 179, 214, 0.14)' }}>
            <div style={{ color: '#94A3B8', fontSize: '12px', fontWeight: 500 }}>{t('ui.gtCapSpeedLabel')}</div>
            <div className="caelus-mono-num" style={{ color: '#F1F5F9', fontWeight: 600, marginTop: '2px' }}>
              {gtStr} · {capStr} · {speedStr}
            </div>
          </div>
        </div>
      </div>

      {/* Sağ: Teknik Genel Yerleşim (GA) Kesit Planı */}
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '12px' }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <div>
              <div style={{ color: '#F1F5F9', fontSize: '16px', fontWeight: 700 }}>{vessel.name}</div>
              <div style={{ color: '#94A3B8', fontSize: '12px' }}>
                {vessel.vesselClassLabel} {t('ui.classPrefixDot')}{' '}
                {vessel.hasVerifiedParticulars === false || !vessel.classificationSociety ? '—' : CLASS_LABELS[vessel.classificationSociety]}
              </div>
            </div>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                padding: '4px 9px',
                borderRadius: '4px',
                background: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                color: '#7DD3FC',
              }}
            >
              {t('ui.generalArrangement')}
            </span>
          </div>

          <div
            style={{
              background: '#0B1426',
              border: '1px solid rgba(148, 179, 214, 0.16)',
              borderRadius: '6px',
              padding: '10px',
            }}
          >
            <svg
              viewBox="0 0 560 210"
              width="100%"
              height="176"
              role="img"
              aria-label={pickLocaleText(
                {
                  tr: `${vessel.name} Teknik Profil Planı`,
                  en: `${vessel.name} Technical Profile Plan`,
                },
                locale
              )}
            >
              <defs>
                <pattern id="gaGridLight" width="28" height="28" patternUnits="userSpaceOnUse">
                  <path d="M 28 0 L 0 0 0 28" fill="none" stroke="rgba(148, 179, 214, 0.12)" strokeWidth="0.8" />
                </pattern>
              </defs>
              <rect width="560" height="210" fill="url(#gaGridLight)" />

              <line x1="48" y1="22" x2="512" y2="22" stroke="#64748B" strokeWidth="1" strokeDasharray="3 2" />
              <line x1="48" y1="16" x2="48" y2="28" stroke="#64748B" strokeWidth="1.2" />
              <line x1="512" y1="16" x2="512" y2="28" stroke="#64748B" strokeWidth="1.2" />
              <text x="280" y="16" fill="#CBD5E1" fontSize="10" textAnchor="middle" fontFamily="JetBrains Mono, monospace">
                {t('ui.loaColon')} {loaStr} {t('ui.pipeBeamColon')} {beamStr} {t('ui.pipeDraftColon')} {draftStr}
              </text>

              <line x1="24" y1="126" x2="536" y2="126" stroke="#38BDF8" strokeWidth="1.4" strokeDasharray="6 3" />
              <text x="534" y="121" fill="#38BDF8" fontSize="9" textAnchor="end" fontFamily="JetBrains Mono, monospace">
                {t('ui.waterlineMarker')}
              </text>

              {isCatamaran ? (
                <g stroke="#38BDF8" fill="rgba(56, 189, 248, 0.16)" strokeWidth="1.4">
                  <path d="M 52 108 L 448 104 L 510 92 L 486 134 L 442 138 L 62 138 L 48 124 Z" />
                  <path d="M 68 106 L 94 80 L 424 80 L 464 104 Z" fill="rgba(226, 232, 240, 0.14)" />
                  <path d="M 136 80 L 164 58 L 368 58 L 398 80 Z" fill="rgba(56, 189, 248, 0.22)" />
                  <path d="M 284 58 L 296 36 L 310 36 M 290 45 L 316 45" fill="none" stroke="#94A3B8" />
                  {Array.from({ length: 14 }).map((_, idx) => (
                    <rect key={idx} x={106 + idx * 21} y={87} width="14" height="9" rx="1.5" fill="#38BDF8" opacity="0.45" stroke="none" />
                  ))}
                  <rect x="40" y="129" width="12" height="7" fill="#F87171" stroke="#F87171" />
                </g>
              ) : (
                <g stroke="#38BDF8" fill="rgba(56, 189, 248, 0.16)" strokeWidth="1.4">
                  <path d="M 50 100 L 462 96 L 508 86 L 492 122 C 506 126, 512 138, 494 142 L 66 142 L 50 126 Z" />
                  <path d="M 64 98 L 82 68 L 430 68 L 456 96 Z" fill="rgba(226, 232, 240, 0.14)" />
                  <path d="M 330 68 L 348 48 L 414 48 L 426 68 Z" fill="rgba(56, 189, 248, 0.22)" />
                  <path d="M 146 68 L 158 42 L 188 42 L 196 68 Z" fill="rgba(248, 113, 113, 0.24)" stroke="#F87171" />
                  <circle cx="64" cy="136" r="5" fill="none" stroke="#F87171" />
                </g>
              )}

              <g transform="translate(0, 162)">
                <line x1="48" y1="20" x2="512" y2="20" stroke="#64748B" strokeDasharray="2 3" />
                {isCatamaran ? (
                  <>
                    <path d="M 56 6 L 452 6 L 508 13 L 452 16 L 56 16 Z" fill="rgba(56,189,248,0.18)" stroke="#94A3B8" strokeWidth="1" />
                    <path d="M 56 24 L 452 24 L 508 27 L 452 34 L 56 34 Z" fill="rgba(56,189,248,0.18)" stroke="#94A3B8" strokeWidth="1" />
                  </>
                ) : (
                  <path d="M 56 7 L 446 7 Q 508 20 446 33 L 56 33 Z" fill="rgba(56,189,248,0.18)" stroke="#94A3B8" strokeWidth="1" />
                )}
                <text x="52" y="44" fill="#94A3B8" fontSize="8.5" fontFamily="JetBrains Mono, monospace">
                  {t('ui.apSternMarker')}
                </text>
                <text x="508" y="44" fill="#94A3B8" fontSize="8.5" textAnchor="end" fontFamily="JetBrains Mono, monospace">
                  {t('ui.fpBowMarker')}
                </text>
              </g>
            </svg>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            paddingTop: '8px',
            borderTop: '1px solid rgba(148, 179, 214, 0.14)',
            fontSize: '12px',
          }}
        >
          <div style={{ color: '#94A3B8' }}>
            <strong style={{ color: '#F1F5F9' }}>{t('ui.propulsionLabel')}</strong> {vessel.propulsionSummary}
          </div>

          {onTrigger3dBuild && (
            <button
              type="button"
              onClick={onTrigger3dBuild}
              disabled={building3d}
              style={{
                background: building3d ? '#334155' : 'linear-gradient(135deg, #0EA5E9 0%, #6366F1 100%)',
                color: '#F8FAFC',
                border: '1px solid rgba(56, 189, 248, 0.4)',
                borderRadius: '6px',
                padding: '8px 14px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: building3d ? 'wait' : 'pointer',
              }}
            >
              {building3d
                ? pickLocaleText(
                    { tr: '3B Model Üretiliyor...', en: 'Building 3D Model...', el: 'Κατασκευή 3D...', fr: 'Création Modèle 3D...' },
                    locale
                  )
                : pickLocaleText(
                    {
                      tr: 'Fotoğraftan 3B Model Üret / Yükselt',
                      en: 'Generate / Upgrade 3D Model from Photo',
                      el: 'Δημιουργία / Αναβάθμιση 3D από Φωτογραφία',
                      fr: 'Générer / Améliorer Modèle 3D depuis Photo',
                    },
                    locale
                  )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
