import React, { useEffect, useRef, useState } from 'react';
import { Ship, ChevronDown, Search, X, CheckCircle2, Loader2 } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  formatVesselMetric,
  resolveVesselPhotoAutonomous,
  searchVerifiedImoVessels,
  type VerifiedImoVessel,
} from '../data/imoVesselsRegistry';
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
  const { t } = useI18n();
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
          background: '#FFFFFF',
          border: selectedVessel ? '1px solid #1E3A8A' : '1px solid #CBD5E1',
          borderRadius: '6px',
          color: '#0F172A',
          fontSize: '12px',
          fontWeight: 600,
          cursor: 'pointer',
          boxShadow: '0 2px 8px rgba(15, 23, 42, 0.08)',
        }}
      >
        {selectedVessel?.photoStatus === 'loading' ? (
          <Loader2 size={14} color="#1E3A8A" className="caelus-spin" aria-label={t('app.photoDownloading')} />
        ) : (
          <Ship size={15} color="#1E3A8A" />
        )}
        <span className="caelus-mono-num">
          {selectedVessel
            ? `${selectedVessel.name} · IMO ${selectedVessel.imo}`
            : 'Gemi Seçin (IMO Sicilli)'}
        </span>
        <ChevronDown size={14} color="#475569" />
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: '42px',
            right: 0,
            width: '410px',
            maxHeight: '460px',
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: '8px',
            boxShadow: '0 16px 40px rgba(15, 23, 42, 0.16)',
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            zIndex: 60,
            color: '#0F172A',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: '#0F172A', fontSize: '12.5px', fontWeight: 700 }}>
              Küresel IMO Gemi Sicili Araması
            </span>
            <button
              type="button"
              onClick={toggleOpen}
              aria-label="Gemi seçiciyi kapat"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#475569',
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
              background: '#F8FAFC',
              border: '1px solid #CBD5E1',
              borderRadius: '6px',
              padding: '7px 10px',
            }}
          >
            {searching ? (
              <Loader2 size={14} color="#1E3A8A" />
            ) : (
              <Search size={14} color="#64748B" />
            )}
            <input
              type="text"
              data-testid="vessel-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Gemi adı, 7 haneli IMO veya MMSI ara..."
              aria-label="Küresel IMO gemi araması"
              style={{
                flex: 1,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: '#0F172A',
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
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: '6px',
                  padding: '6px 10px',
                  color: '#991B1B',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                Seçili gemiyi temizle
              </button>
            )}

            {query.trim().length < 2 ? (
              <div
                data-testid="vessel-search-prompt"
                style={{
                  padding: '16px 12px',
                  borderRadius: '6px',
                  border: '1px dashed #CBD5E1',
                  background: '#F8FAFC',
                  color: '#475569',
                  fontSize: '11.5px',
                  lineHeight: 1.5,
                  textAlign: 'center',
                }}
              >
                Sabit katalog veya varsayılan gemi listesi kullanılmaz. Gerçek IMO sicilinden
                aramak için en az 2 karakter (gemi adı, 7 haneli IMO veya MMSI) girin.
              </div>
            ) : searching && vessels.length === 0 ? (
              <div
                style={{
                  padding: '16px 12px',
                  color: '#475569',
                  fontSize: '11.5px',
                  textAlign: 'center',
                }}
              >
                Küresel IMO veritabanı taranıyor...
              </div>
            ) : searchedOnce && vessels.length === 0 ? (
              <div
                data-testid="vessel-search-empty"
                style={{
                  padding: '16px 12px',
                  borderRadius: '6px',
                  border: '1px solid #E2E8F0',
                  background: '#F8FAFC',
                  color: '#475569',
                  fontSize: '11.5px',
                  textAlign: 'center',
                }}
              >
                Arama kriteriyle eşleşen doğrulanmış IMO gemisi bulunamadı.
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
                    background: isSelected ? '#EFF6FF' : '#FFFFFF',
                    border: isSelected ? '1px solid #1E3A8A' : '1px solid #E2E8F0',
                    borderRadius: '6px',
                    padding: '8px 10px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    color: '#0F172A',
                  }}
                >
                  <div style={{ width: '56px', height: '38px', borderRadius: '4px', overflow: 'hidden', flexShrink: 0, border: '1px solid #E2E8F0' }}>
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
                          color: '#0F172A',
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
                        style={{ color: '#1E3A8A', fontSize: '11px', fontWeight: 600 }}
                      >
                        IMO {v.imo}
                      </span>
                    </div>
                    <div
                      className="caelus-mono-num"
                      style={{ color: '#475569', fontSize: '11px', marginTop: '2px' }}
                    >
                      {v.flag} · LOA {loaText} · B {beamText} · D {draftText} · {gtText}
                    </div>
                  </div>
                  {isSelected && <CheckCircle2 size={15} color="#1E3A8A" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
