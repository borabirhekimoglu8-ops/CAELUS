import React, { useEffect, useRef, useState } from 'react';
import { Building2, Plus, Upload, Check, X, Search, Ship, RefreshCw } from 'lucide-react';
import type { CompanyProfile } from '../../contracts/fleetStudioIpc';
import { VERIFIED_MARITIME_PORTS } from '../../data/portsRegistry';
import { sha256HexSync } from '../../core/provenance';
import { useI18n } from '../../i18n';

interface LiveGleifCompanyItem {
  lei: string;
  legalName: string;
  shortCode: string;
  country: string;
  city: string;
  homePortUnLocode: string;
  status: string;
  source: string;
  sourceUrl: string;
}

interface LiveFleetVesselItem {
  imo: string;
  mmsi: string;
  name: string;
  flag: string;
  loaMeters: number | null;
  beamMeters: number | null;
  source: string;
  sourceUrl: string;
  imageUrl: string | null;
}

const LIVE_PICKER_COPY: Record<
  'tr' | 'en' | 'el' | 'fr',
  {
    gleifTitle: string;
    searchPlaceholder: string;
    searchBtn: string;
    searching: string;
    selectCompanyBtn: string;
    liveFleetTitle: string;
    scanFleetBtn: string;
    scanningFleet: string;
    pickVesselBtn: string;
    noCompanies: string;
    noVessels: string;
  }
> = {
  tr: {
    gleifTitle: 'CANLI RESMİ DENİZCİLİK ŞİRKETLERİ (GLEIF LEI)',
    searchPlaceholder: 'Şirket ara (Maersk, Arkas, DFDS, Grimaldi, Stena, Tallink...)',
    searchBtn: 'GLEIF Ara',
    searching: 'Taranıyor...',
    selectCompanyBtn: 'Seç',
    liveFleetTitle: 'GERÇEK FİLO GEMİLERİ (WİKİDATA IMO + CANLI AIS)',
    scanFleetBtn: 'Filoyu Tara',
    scanningFleet: 'Filo taranıyor...',
    pickVesselBtn: 'Seç & 3B Üret',
    noCompanies: 'Resmi GLEIF kaydı bulunamadı.',
    noVessels: 'Bu şirket için canlı IMO gemisi bulunamadı.',
  },
  en: {
    gleifTitle: 'LIVE OFFICIAL MARITIME COMPANIES (GLEIF LEI)',
    searchPlaceholder: 'Search operator (Maersk, Arkas, DFDS, Grimaldi, Stena, Tallink...)',
    searchBtn: 'Search GLEIF',
    searching: 'Searching...',
    selectCompanyBtn: 'Select',
    liveFleetTitle: 'REAL FLEET VESSELS (WIKIDATA IMO + LIVE AIS)',
    scanFleetBtn: 'Scan Fleet',
    scanningFleet: 'Scanning fleet...',
    pickVesselBtn: 'Pick & Forge 3D',
    noCompanies: 'No official GLEIF records found.',
    noVessels: 'No live IMO vessels found for this company.',
  },
  el: {
    gleifTitle: 'ΖΩΝΤΑΝΕΣ ΕΠΙΣΗΜΕΣ ΝΑΥΤΙΛΙΑΚΕΣ ΕΤΑΙΡΕΙΕΣ (GLEIF LEI)',
    searchPlaceholder: 'Αναζήτηση εταιρείας (Maersk, Attica, DFDS, Grimaldi, Stena...)',
    searchBtn: 'Αναζήτηση GLEIF',
    searching: 'Αναζήτηση...',
    selectCompanyBtn: 'Επιλογή',
    liveFleetTitle: 'ΠΡΑΓΜΑΤΙΚΑ ΠΛΟΙΑ ΣΤΟΛΟΥ (WIKIDATA IMO + LIVE AIS)',
    scanFleetBtn: 'Σάρωση Στόλου',
    scanningFleet: 'Σάρωση στόλου...',
    pickVesselBtn: 'Επιλογή & 3D',
    noCompanies: 'Δεν βρέθηκαν εγγραφές GLEIF.',
    noVessels: 'Δεν βρέθηκαν ζωντανά πλοία IMO.',
  },
  fr: {
    gleifTitle: 'COMPAGNIES MARITIMES OFFICIELLES EN DIRECT (GLEIF LEI)',
    searchPlaceholder: 'Rechercher un armateur (Maersk, CMA, DFDS, Grimaldi, Stena...)',
    searchBtn: 'Chercher GLEIF',
    searching: 'Recherche...',
    selectCompanyBtn: 'Choisir',
    liveFleetTitle: 'NAVIRES RÉELS DE LA FLOTTE (WIKIDATA IMO + AIS)',
    scanFleetBtn: 'Scanner la flotte',
    scanningFleet: 'Scan en cours...',
    pickVesselBtn: 'Choisir & 3D',
    noCompanies: 'Aucun enregistrement GLEIF trouvé.',
    noVessels: 'Aucun navire IMO en direct trouvé.',
  },
};

interface CompanyProfileBarProps {
  companies: readonly CompanyProfile[];
  activeCompany: CompanyProfile | null;
  onSelectCompany: (companyId: string) => void;
  onCreateCompany: (input: {
    legalName: string;
    shortCode?: string;
    brandColorHex: string;
    accentColorHex?: string;
    homePortUnLocode: string;
    logoAssetSha256?: string | null;
    logoDataUrl?: string | null;
  }) => CompanyProfile;
  onSelectLiveVesselImo?: (imo: string, vesselName: string) => void;
  onNotify?: (msg: string) => void;
}

/**
 * CAELUS OS — Company Profile Strip & Inline Creator
 * Pure Frosted Paper corporate controls (OKLCH, WCAG AAA, `.caelus-input`, zero drop-shadow).
 */
export const CompanyProfileBar: React.FC<CompanyProfileBarProps> = ({
  companies,
  activeCompany,
  onSelectCompany,
  onCreateCompany,
  onSelectLiveVesselImo,
  onNotify,
}) => {
  const { tf, t, locale } = useI18n();
  const pickerLocale: 'tr' | 'en' | 'el' | 'fr' =
    locale.startsWith('en') ? 'en' : locale.startsWith('el') ? 'el' : locale.startsWith('fr') ? 'fr' : 'tr';
  const copy = LIVE_PICKER_COPY[pickerLocale];
  const [creating, setCreating] = useState<boolean>(companies.length === 0);
  const [gleifQuery, setGleifQuery] = useState<string>('');
  const [gleifLoading, setGleifLoading] = useState<boolean>(false);
  const [gleifCompanies, setGleifCompanies] = useState<LiveGleifCompanyItem[]>([]);
  const [fleetLoading, setFleetLoading] = useState<boolean>(false);
  const [liveFleetVessels, setLiveFleetVessels] = useState<LiveFleetVesselItem[]>([]);

  const fetchLiveCompanies = async (q: string) => {
    if (typeof fetch !== 'function') return;
    setGleifLoading(true);
    try {
      const resp = await fetch(`/api/v1/fleet/companies/search?q=${encodeURIComponent(q.trim())}`);
      if (resp.ok) {
        const data = (await resp.json()) as { companies?: LiveGleifCompanyItem[] };
        if (Array.isArray(data.companies)) {
          setGleifCompanies(data.companies);
        }
      }
    } catch {
      // Ignore offline network errors cleanly
    } finally {
      setGleifLoading(false);
    }
  };

  const fetchLiveFleet = async (companyName: string) => {
    if (typeof fetch !== 'function' || !companyName.trim()) return;
    setFleetLoading(true);
    try {
      const resp = await fetch(
        `/api/v1/fleet/companies/vessels?company=${encodeURIComponent(companyName.trim())}`
      );
      if (resp.ok) {
        const data = (await resp.json()) as { vessels?: LiveFleetVesselItem[] };
        if (Array.isArray(data.vessels)) {
          setLiveFleetVessels(data.vessels);
        }
      }
    } catch {
      // Ignore offline network errors cleanly
    } finally {
      setFleetLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const host = window.location?.hostname ?? '';
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      void fetchLiveCompanies('');
    }
  }, []);

  useEffect(() => {
    if (activeCompany?.legalName) {
      void fetchLiveFleet(activeCompany.legalName);
    } else {
      setLiveFleetVessels([]);
    }
  }, [activeCompany?.legalName]);

  const handleSelectGleifCompany = (item: LiveGleifCompanyItem) => {
    const existing = companies.find(
      (c) => c.legalName.toLowerCase() === item.legalName.toLowerCase()
    );
    if (existing) {
      onSelectCompany(existing.companyId);
      setCreating(false);
      void fetchLiveFleet(existing.legalName);
      return;
    }
    const created = onCreateCompany({
      legalName: item.legalName,
      shortCode: item.shortCode,
      brandColorHex: '#0F172A',
      accentColorHex: '#0284C7',
      homePortUnLocode: item.homePortUnLocode,
      logoAssetSha256: null,
      logoDataUrl: null,
    });
    setCreating(false);
    onNotify?.(tf('fleet-company-created-toast', { name: created.legalName }));
    void fetchLiveFleet(created.legalName);
  };
  const [legalName, setLegalName] = useState<string>('');
  const [shortCode, setShortCode] = useState<string>('');
  const [homePortUnLocode, setHomePortUnLocode] = useState<string>(
    VERIFIED_MARITIME_PORTS[0]?.unlocode ?? 'TRIZM'
  );
  const [brandColorHex, setBrandColorHex] = useState<string>('#1E3A5F');
  const [accentColorHex, setAccentColorHex] = useState<string>('#0369A1');
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [logoSha, setLogoSha] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const handleLogoFile = async (file: File | null | undefined) => {
    if (!file) return;
    const buf = await file.arrayBuffer();
    const sha = sha256HexSync(new Uint8Array(buf));
    setLogoSha(sha);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (legalName.trim().length < 2) return;
    const created = onCreateCompany({
      legalName: legalName.trim(),
      shortCode: shortCode.trim() || undefined,
      brandColorHex,
      accentColorHex,
      homePortUnLocode,
      logoAssetSha256: logoSha,
      logoDataUrl,
    });
    setLegalName('');
    setShortCode('');
    setLogoDataUrl(null);
    setLogoSha(null);
    setCreating(false);
    onNotify?.(tf('fleet-company-created-toast', { name: created.legalName }));
  };

  return (
    <section
      data-testid="fleet-company-profile-bar"
      className="caelus-panel"
      style={{
        padding: '12px',
        background: 'var(--caelus-surface)',
        borderColor: 'var(--caelus-border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Building2 size={14} color="var(--caelus-accent-cyan)" />
          <span className="caelus-label-xs">{tf('fleet-company-heading')}</span>
        </div>
        <button
          type="button"
          data-testid="fleet-new-company-btn"
          className={creating ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
          onClick={() => setCreating((v) => !v)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 9px',
            fontSize: '11px',
          }}
        >
          {creating ? <X size={11} /> : <Plus size={11} />}
          <span>{creating ? tf('btn-close') : tf('fleet-company-new-btn')}</span>
        </button>
      </div>

      {/* Active Company Selector Strip */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span
          data-testid="fleet-company-brand-swatch"
          aria-hidden="true"
          style={{
            width: '26px',
            height: '26px',
            borderRadius: '4px',
            border: '1px solid var(--caelus-border-strong)',
            background: activeCompany?.brandColorHex ?? 'rgba(11, 20, 38, 0.84)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          {activeCompany?.logoDataUrl ? (
            <img
              src={activeCompany.logoDataUrl}
              alt={activeCompany.legalName}
              style={{ width: '100%', height: '100%', objectFit: 'contain', background: 'rgba(15, 25, 45, 0.85)' }}
            />
          ) : null}
        </span>

        <select
          aria-label={tf('fleet-company-select-aria')}
          data-testid="fleet-company-select"
          className="caelus-input"
          value={activeCompany?.companyId ?? ''}
          onChange={(e) => onSelectCompany(e.target.value)}
          style={{ flex: 1, fontSize: '12px', fontWeight: 600, height: '32px', padding: '0 8px' }}
        >
          {companies.length === 0 ? (
            <option value="">{tf('fleet-company-none')}</option>
          ) : (
            companies.map((c) => (
              <option key={c.companyId} value={c.companyId}>
                {c.legalName} ({c.homePortUnLocode})
              </option>
            ))
          )}
        </select>

        {activeCompany && (
          <span
            className="caelus-telemetry-num"
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              color: 'var(--caelus-ink-primary)',
              padding: '3px 7px',
              borderRadius: '4px',
              border: '1px solid var(--caelus-border-subtle)',
              background: 'rgba(11, 20, 38, 0.84)',
              flexShrink: 0,
            }}
          >
            {activeCompany.homePortUnLocode}
          </span>
        )}
      </div>

      {/* Live GLEIF Official Maritime Company Picker */}
      <div
        data-testid="fleet-gleif-company-picker"
        style={{
          border: '1px solid #222222',
          background: '#05080F',
          padding: '8px',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <span className="caelus-label-xs">{copy.gleifTitle}</span>
        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            type="text"
            data-testid="fleet-gleif-search-input"
            className="caelus-input"
            value={gleifQuery}
            onChange={(e) => setGleifQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void fetchLiveCompanies(gleifQuery);
              }
            }}
            placeholder={copy.searchPlaceholder}
            style={{ flex: 1, fontSize: '11.5px', height: '30px', borderRadius: '0px' }}
          />
          <button
            type="button"
            data-testid="fleet-gleif-search-btn"
            className="caelus-btn-primary"
            disabled={gleifLoading}
            onClick={() => void fetchLiveCompanies(gleifQuery)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '0 10px',
              height: '30px',
              fontSize: '11px',
              borderRadius: '0px',
            }}
          >
            <Search size={11} />
            <span>{gleifLoading ? copy.searching : copy.searchBtn}</span>
          </button>
        </div>

        {gleifCompanies.length > 0 && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              maxHeight: '220px',
              overflowY: 'auto',
            }}
          >
            {gleifCompanies.slice(0, 35).map((item) => (
              <div
                key={item.lei}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  padding: '5px 7px',
                  border: '1px solid #1E293B',
                  background: '#0A101D',
                  fontSize: '11px',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.legalName}
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '10px', color: '#94A3B8' }}>
                    {`${item.country} · ${item.homePortUnLocode} · LEI ${item.lei.slice(0, 12)}…`}
                  </div>
                </div>
                <button
                  type="button"
                  className="caelus-btn-ghost"
                  onClick={() => handleSelectGleifCompany(item)}
                  style={{
                    padding: '3px 8px',
                    fontSize: '10.5px',
                    borderRadius: '0px',
                    border: '1px solid #334155',
                    flexShrink: 0,
                  }}
                >
                  {copy.selectCompanyBtn}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Real Fleet Vessels for Selected Company */}
      {activeCompany && (
        <div
          data-testid="fleet-live-company-vessels"
          style={{
            border: '1px solid #222222',
            background: '#05080F',
            padding: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <Ship size={12} color="var(--caelus-accent-cyan)" />
              <span className="caelus-label-xs">{copy.liveFleetTitle}</span>
            </div>
            <button
              type="button"
              className="caelus-btn-ghost"
              disabled={fleetLoading}
              onClick={() => void fetchLiveFleet(activeCompany.legalName)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '2px 7px',
                fontSize: '10.5px',
                borderRadius: '0px',
              }}
            >
              <RefreshCw size={10} />
              <span>{fleetLoading ? copy.scanningFleet : copy.scanFleetBtn}</span>
            </button>
          </div>

          {liveFleetVessels.length > 0 ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                maxHeight: '220px',
                overflowY: 'auto',
              }}
            >
              {liveFleetVessels.slice(0, 35).map((v) => (
                <div
                  key={v.imo}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                    padding: '5px 7px',
                    border: '1px solid #1E293B',
                    background: '#0A101D',
                    fontSize: '11px',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {v.name}
                    </div>
                    <div className="caelus-telemetry-num" style={{ fontSize: '10px', color: '#94A3B8' }}>
                      {`IMO ${v.imo}${v.mmsi ? ` · MMSI ${v.mmsi}` : ''}${v.loaMeters ? ` · ${v.loaMeters}m` : ''}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="caelus-btn-primary"
                    onClick={() => onSelectLiveVesselImo?.(v.imo, v.name)}
                    style={{
                      padding: '3px 8px',
                      fontSize: '10.5px',
                      borderRadius: '0px',
                      flexShrink: 0,
                    }}
                  >
                    {copy.pickVesselBtn}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            !fleetLoading && (
              <div style={{ fontSize: '11px', color: '#94A3B8' }}>{copy.noVessels}</div>
            )
          )}
        </div>
      )}

      {/* Inline Company Profile Creator */}
      {creating && (
        <form
          onSubmit={handleSubmit}
          data-testid="fleet-company-create-form"
          style={{
            paddingTop: '10px',
            borderTop: '1px solid var(--caelus-border-subtle)',
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
            gap: '8px',
          }}
        >
          <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
            <span className="caelus-label-xs">{tf('fleet-company-legal-name')}</span>
            <input
              type="text"
              required
              data-testid="company-legal-name-input"
              className="caelus-input"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              placeholder={t('ui.sampleCompanyPh')}
              style={{ fontSize: '12px', width: '100%', minWidth: 0, boxSizing: 'border-box' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
            <span className="caelus-label-xs">{tf('fleet-company-short-code')}</span>
            <input
              type="text"
              data-testid="company-short-code-input"
              className="caelus-input caelus-telemetry-num"
              maxLength={8}
              value={shortCode}
              onChange={(e) => setShortCode(e.target.value.toUpperCase())}
              placeholder={t('ui.sampleShortCodePh')}
              style={{ fontSize: '12px', width: '100%', minWidth: 0, boxSizing: 'border-box' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
            <span className="caelus-label-xs">{tf('fleet-company-home-port')}</span>
            <select
              data-testid="company-home-port-select"
              className="caelus-input caelus-telemetry-num"
              value={homePortUnLocode}
              onChange={(e) => setHomePortUnLocode(e.target.value)}
              style={{ fontSize: '12px', height: '32px', padding: '0 8px', width: '100%', minWidth: 0, boxSizing: 'border-box' }}
            >
              {VERIFIED_MARITIME_PORTS.slice(0, 40).map((p) => (
                <option key={p.unlocode} value={p.unlocode}>
                  {p.unlocode} — {p.name}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span className="caelus-label-xs">{tf('fleet-company-brand-color')}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="color"
                aria-label={tf('fleet-company-brand-color')}
                data-testid="company-brand-color-input"
                value={brandColorHex}
                onChange={(e) => setBrandColorHex(e.target.value.toUpperCase())}
                style={{
                  width: '32px',
                  height: '30px',
                  border: '1px solid var(--caelus-border-strong)',
                  borderRadius: '4px',
                  background: 'rgba(11, 20, 38, 0.84)',
                  padding: '2px',
                  cursor: 'pointer',
                }}
              />
              <input
                type="text"
                aria-label={tf('fleet-company-brand-color')}
                className="caelus-input caelus-telemetry-num"
                value={brandColorHex}
                onChange={(e) => setBrandColorHex(e.target.value.toUpperCase())}
                style={{ flex: 1, fontSize: '11.5px', height: '30px' }}
              />
            </div>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span className="caelus-label-xs">{tf('fleet-company-accent-color')}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="color"
                aria-label={tf('fleet-company-accent-color')}
                value={accentColorHex}
                onChange={(e) => setAccentColorHex(e.target.value.toUpperCase())}
                style={{
                  width: '32px',
                  height: '30px',
                  border: '1px solid var(--caelus-border-strong)',
                  borderRadius: '4px',
                  background: 'rgba(11, 20, 38, 0.84)',
                  padding: '2px',
                  cursor: 'pointer',
                }}
              />
              <input
                type="text"
                aria-label={tf('fleet-company-accent-color')}
                className="caelus-input caelus-telemetry-num"
                value={accentColorHex}
                onChange={(e) => setAccentColorHex(e.target.value.toUpperCase())}
                style={{ flex: 1, fontSize: '11.5px', height: '30px' }}
              />
            </div>
          </label>

          <div
            style={{
              gridColumn: '1 / -1',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              paddingTop: '4px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input
                ref={logoInputRef}
                type="file"
                data-testid="company-logo-file-input"
                accept="image/png,image/svg+xml,image/webp,image/jpeg"
                aria-label={tf('fleet-company-logo')}
                style={{ display: 'none' }}
                onChange={(e) => {
                  void handleLogoFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="caelus-btn-ghost"
                onClick={() => logoInputRef.current?.click()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 9px',
                  fontSize: '11px',
                }}
              >
                <Upload size={12} />
                <span>{tf('fleet-company-logo-upload')}</span>
              </button>
              {logoSha && (
                <span className="caelus-telemetry-num" style={{ fontSize: '10px', color: 'var(--caelus-ink-muted)' }}>
                  {t('ui.labelSha')} {logoSha.slice(0, 10)}
                </span>
              )}
            </div>

            <button
              type="submit"
              data-testid="company-save-submit-btn"
              className="caelus-btn-primary"
              disabled={legalName.trim().length < 2}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 12px',
                fontSize: '11.5px',
              }}
            >
              <Check size={12} />
              <span>{tf('fleet-company-save-btn')}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
