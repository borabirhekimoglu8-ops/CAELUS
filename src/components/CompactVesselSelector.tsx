import React, { useEffect, useRef, useState } from 'react';
import { Ship, ChevronDown, Search, X, CheckCircle2, Loader2 } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  formatVesselMetric,
  resolveVesselPhotoAutonomous,
  searchVerifiedImoVessels,
  type VerifiedImoVessel,
} from '../data/imoVesselsRegistry';
import {
  sealedRecordToVerifiedImoVessel,
  useFleetVaultStore,
} from '../data/fleetVaultStore';
import { VesselTypeSilhouette } from './VesselTypeSilhouette';

interface CompactVesselSelectorProps {
  selectedVessel: VerifiedImoVessel | null;
  onSelectVessel: (vessel: VerifiedImoVessel | null) => void;
  forceOpen?: boolean;
  onCloseForceOpen?: () => void;
  offlineMode?: boolean;
}

/**
 * Sıfır örnek gemi içeren %100 gerçek küresel `/api/vessels` (IMO / MMSI / Gemi Adı) seçici.
 * Yerel kasada fotoğrafı olmayan gemilerde teknik silüet gösterir ve seçimle birlikte arka planda
 * otonom IMO fotoğraf tarama + Anti-Junk kapısını tetikler.
 */
export const CompactVesselSelector: React.FC<CompactVesselSelectorProps> = ({
  selectedVessel,
  onSelectVessel,
  forceOpen = false,
  onCloseForceOpen,
  offlineMode = false,
}) => {
  const { locale, t, tf } = useI18n();
  const fleetVault = useFleetVaultStore();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [vessels, setVessels] = useState<VerifiedImoVessel[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    if (forceOpen) {
      setOpen(true);
    }
  }, [forceOpen]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setVessels([]);
      setSearching(false);
      setSearchedOnce(false);
      return;
    }

    const seq = ++reqSeqRef.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchVerifiedImoVessels(trimmed, 15)
        .then((res) => {
          if (seq !== reqSeqRef.current) return;
          setVessels(res);
          setSearchedOnce(true);
        })
        .catch(() => {
          if (seq !== reqSeqRef.current) return;
          setVessels([]);
          setSearchedOnce(true);
        })
        .finally(() => {
          if (seq === reqSeqRef.current) {
            setSearching(false);
          }
        });
    }, 140);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query]);

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (!next && onCloseForceOpen) {
      onCloseForceOpen();
    }
  };

  const handleChooseVessel = (v: VerifiedImoVessel) => {
    const initialPhotoStatus = v.photoUrl
      ? 'loaded'
      : offlineMode
        ? 'silhouette'
        : 'loading';
    onSelectVessel({ ...v, photoStatus: initialPhotoStatus });
    toggleOpen();
    if (!v.photoUrl) {
      void resolveVesselPhotoAutonomous(v.imo, {
        offline: offlineMode,
        vesselName: v.name,
      }).then((res) => {
        if (res.ok && res.localUrl) {
          const updated: VerifiedImoVessel = {
            ...v,
            photoUrl: res.localUrl,
            photoSha256: res.sha256,
            photoRegistry: res.sourceRegistry,
            photoStatus: 'loaded',
            photoAttribution: res.sourceRegistry
              ? `${res.sourceRegistry} · IMO ${v.imo}`
              : v.photoAttribution,
          };
          setVessels((prev) => prev.map((item) => (item.imo === v.imo ? updated : item)));
          onSelectVessel(updated);
        } else {
          onSelectVessel({ ...v, photoStatus: 'silhouette' });
        }
      });
    }
  };

  return (
    <div style={{ position: 'relative' }} data-testid="compact-vessel-selector">
      <button
        type="button"
        onClick={toggleOpen}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          height: '36px',
          padding: '0 12px',
          background: 'rgba(15, 25, 45, 0.84)',
          border: selectedVessel ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid var(--caelus-border-subtle)',
          borderRadius: '0px',
          color: 'var(--caelus-ink-primary)',
          fontSize: '12px',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        {selectedVessel?.photoStatus === 'loading' ? (
          <Loader2 size={14} color="#38BDF8" className="caelus-spin" aria-label={t('app.photoDownloading')} />
        ) : (
          <Ship size={15} color="#38BDF8" />
        )}
        <span className="caelus-mono-num">
          {selectedVessel
            ? `${selectedVessel.name} · IMO ${selectedVessel.imo}`
            : locale === 'en'
              ? 'Select Vessel (IMO Registered)'
              : locale === 'el'
                ? 'Επιλογή Πλοίου (Μητρώο IMO)'
                : locale === 'fr'
                  ? 'Choisir un Navire (Registre IMO)'
                  : 'Gemi Seçin (IMO Sicilli)'}
        </span>
        <ChevronDown size={14} color="#94A3B8" />
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: '42px',
            right: 0,
            width: '410px',
            maxWidth: 'calc(100vw - 28px)',
            maxHeight: '460px',
            background: '#05080F',
            border: '1px solid #334155',
            borderRadius: '0px',
            boxShadow: 'none',
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            zIndex: 90,
            color: 'var(--caelus-ink-primary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--caelus-ink-primary)', fontSize: '12.5px', fontWeight: 700 }}>
              {t('ui.globalImoRegistrySearch')}
            </span>
            <button
              type="button"
              onClick={toggleOpen}
              aria-label={t('ui.closeVesselSelectorAria')}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#94A3B8',
                cursor: 'pointer',
                padding: '2px',
              }}
            >
              <X size={15} />
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              background: 'rgba(7, 13, 25, 0.88)',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '6px',
              padding: '7px 10px',
            }}
          >
            {searching ? (
              <Loader2 size={14} color="#38BDF8" />
            ) : (
              <Search size={14} color="#94A3B8" />
            )}
            <input
              type="text"
              data-testid="vessel-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('ui.vesselSearchPlaceholder')}
              aria-label={t('ui.globalImoSearchAria')}
              style={{
                flex: 1,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: 'var(--caelus-ink-primary)',
                fontSize: '12px',
              }}
            />
          </div>

          <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {selectedVessel && (
              <button
                type="button"
                onClick={() => {
                  onSelectVessel(null);
                  toggleOpen();
                }}
                style={{
                  background: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(248, 113, 113, 0.4)',
                  borderRadius: '6px',
                  padding: '6px 10px',
                  color: '#F87171',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                {t('ui.clearSelectedVessel')}
              </button>
            )}

            {fleetVault.vessels.length > 0 && (
              <div
                data-testid="compact-selector-vaulted-fleet"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                  paddingBottom: '8px',
                  borderBottom: '1px solid var(--caelus-border-subtle)',
                }}
              >
                <span className="caelus-label-xs">
                  {tf('fleet-vaulted-heading', { count: fleetVault.vessels.length })}
                </span>
                {fleetVault.vessels.map((rec) => {
                  const mapped = sealedRecordToVerifiedImoVessel(rec);
                  const isSel = selectedVessel?.imo === rec.imo;
                  return (
                    <button
                      key={`vault-${rec.imo}`}
                      type="button"
                      data-testid={`vault-vessel-option-${rec.imo}`}
                      onClick={() => handleChooseVessel(mapped)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '7px 10px',
                        borderRadius: '6px',
                        background: isSel ? 'rgba(56, 189, 248, 0.14)' : 'rgba(11, 20, 38, 0.78)',
                        border: isSel ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid var(--caelus-border-subtle)',
                        borderLeft: `3px solid ${rec.brandColorHex}`,
                        cursor: 'pointer',
                        textAlign: 'left',
                        color: 'var(--caelus-ink-primary)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                          {rec.name}
                        </div>
                        <div className="caelus-telemetry-num" style={{ fontSize: '10.5px', color: 'var(--caelus-ink-muted)' }}>
                          {t('ui.labelImo')} {rec.imo} · {rec.loaMeters}×{rec.beamMeters}×{rec.draftMeters} {t('ui.unitMeterDot')} {rec.companyLegalName}
                        </div>
                      </div>
                      {isSel && <CheckCircle2 size={14} color="#38BDF8" />}
                    </button>
                  );
                })}
              </div>
            )}

            {query.trim().length < 2 ? (
              <div
                data-testid="vessel-search-prompt"
                style={{
                  padding: '16px 12px',
                  borderRadius: '6px',
                  border: '1px dashed var(--caelus-border-strong)',
                  background: 'rgba(11, 20, 38, 0.72)',
                  color: 'var(--caelus-ink-muted)',
                  fontSize: '11.5px',
                  lineHeight: 1.5,
                  textAlign: 'center',
                }}
              >
                {t('ui.imoSearchEmptyHint')}
              </div>
            ) : searching && vessels.length === 0 ? (
              <div
                style={{
                  padding: '16px 12px',
                  color: 'var(--caelus-ink-muted)',
                  fontSize: '11.5px',
                  textAlign: 'center',
                }}
              >
                {t('ui.scanningGlobalImoDb')}
              </div>
            ) : searchedOnce && vessels.length === 0 ? (
              <div
                data-testid="vessel-search-empty"
                style={{
                  padding: '16px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--caelus-border-subtle)',
                  background: 'rgba(11, 20, 38, 0.72)',
                  color: 'var(--caelus-ink-muted)',
                  fontSize: '11.5px',
                  textAlign: 'center',
                }}
              >
                {t('ui.noVerifiedImoFound')}
              </div>
            ) : null}

            {vessels.map((v) => {
              const isSelected = selectedVessel?.imo === v.imo;
              const loaText = formatVesselMetric(v, v.loaMeters, 1, 'm');
              const beamText = formatVesselMetric(v, v.beamMeters, 1, 'm');
              const draftText = formatVesselMetric(v, v.draftMeters, 2, 'm');
              const gtText = formatVesselMetric(v, v.grossTonnage, 0, 'GT');

              return (
                <button
                  key={v.imo}
                  type="button"
                  data-testid={`vessel-option-${v.imo}`}
                  onClick={() => handleChooseVessel(v)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    background: isSelected ? 'rgba(56, 189, 248, 0.14)' : 'rgba(11, 20, 38, 0.78)',
                    border: isSelected ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid var(--caelus-border-subtle)',
                    borderRadius: '6px',
                    padding: '8px 10px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    color: 'var(--caelus-ink-primary)',
                  }}
                >
                  <div style={{ width: '56px', height: '38px', borderRadius: '4px', overflow: 'hidden', flexShrink: 0, border: '1px solid var(--caelus-border-subtle)' }}>
                    {v.photoUrl ? (
                      <img
                        src={v.photoUrl}
                        alt={`${v.name} IMO ${v.imo}`}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          display: 'block',
                        }}
                      />
                    ) : (
                      <VesselTypeSilhouette hullType={v.hullType} imo={v.imo} name={v.name} compact />
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                      }}
                    >
                      <span
                        style={{
                          color: 'var(--caelus-ink-primary)',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {v.name}
                      </span>
                      <span
                        className="caelus-mono-num"
                        style={{ color: '#38BDF8', fontSize: '11px', fontWeight: 600 }}
                      >
                        {t('ui.labelImo')} {v.imo}
                      </span>
                    </div>
                    <div
                      className="caelus-mono-num"
                      style={{ color: 'var(--caelus-ink-muted)', fontSize: '11px', marginTop: '2px' }}
                    >
                      {v.flag} {t('ui.dotLoa')} {loaText} {t('ui.dotBeam')} {beamText} {t('ui.dotDraft')} {draftText} · {gtText}
                    </div>
                  </div>
                  {isSelected && <CheckCircle2 size={15} color="#38BDF8" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
