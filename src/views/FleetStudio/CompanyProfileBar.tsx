import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Plus, Upload, Check, Search, Ship, RefreshCw, Filter } from 'lucide-react';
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

type CompanyPanelTab = 'gleif' | 'fleet' | 'manual';

const QUICK_OPERATORS = [
  'Arkas',
  'Turkon',
  'Maersk',
  'MSC',
  'CMA CGM',
  'Hapag-Lloyd',
  'COSCO',
  'Evergreen',
  'ZIM',
  'DFDS',
  'Attica',
  'Grimaldi',
  'Tallink',
  'Stena',
  'Viking Line',
  'Brittany Ferries',
  'Balearia',
  'Hurtigruten',
] as const;

const COUNTRY_FILTER_OPTIONS = [
  'ALL',
  'TR',
  'GR',
  'DK',
  'FR',
  'IT',
  'DE',
  'NL',
  'SE',
  'FI',
  'NO',
  'GB',
  'CH',
  'CN',
  'SG',
] as const;

const LIVE_PICKER_COPY: Record<
  'tr' | 'en' | 'el' | 'fr',
  {
    tabGleif: string;
    tabFleet: string;
    tabManual: string;
    searchPlaceholder: string;
    searchBtn: string;
    searching: string;
    allCountries: string;
    selectCompanyBtn: string;
    selectedBadge: string;
    vesselFilterPlaceholder: string;
    allLengths: string;
    allSources: string;
    sourceWikidata: string;
    sourceAis: string;
    scanFleetBtn: string;
    scanningFleet: string;
    pickVesselBtn: string;
    noCompanies: string;
    noVessels: string;
    selectCompanyFirst: string;
    resultsUnit: string;
  }
> = {
  tr: {
    tabGleif: '01 · Şirket Seç (GLEIF)',
    tabFleet: '02 · Gerçek Filo',
    tabManual: '03 · Elle Ekle',
    searchPlaceholder: 'Armatör / şirket ara (Arkas, Maersk, MSC, DFDS...)',
    searchBtn: 'Ara',
    searching: 'Aranıyor...',
    allCountries: 'Tüm Ülkeler',
    selectCompanyBtn: 'Seç',
    selectedBadge: 'AKTİF',
    vesselFilterPlaceholder: 'Gemi adı veya 7 haneli IMO filtrele...',
    allLengths: 'Tüm Boylar',
    allSources: 'Tüm Kaynaklar',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'Canlı AIS',
    scanFleetBtn: 'Yenile',
    scanningFleet: 'Taranıyor...',
    pickVesselBtn: 'Seç & 3B',
    noCompanies: 'Filtreye uygun resmi GLEIF şirketi bulunamadı.',
    noVessels: 'Filtreye uygun canlı IMO gemisi bulunamadı.',
    selectCompanyFirst: 'Gerçek filoyu görmek için önce 01 · Şirket Seç sekmesinden bir armatör seçin.',
    resultsUnit: 'kayıt',
  },
  en: {
    tabGleif: '01 · Select Company',
    tabFleet: '02 · Real Fleet',
    tabManual: '03 · Manual Add',
    searchPlaceholder: 'Search maritime operator (Arkas, Maersk, MSC, DFDS...)',
    searchBtn: 'Search',
    searching: 'Searching...',
    allCountries: 'All Countries',
    selectCompanyBtn: 'Select',
    selectedBadge: 'ACTIVE',
    vesselFilterPlaceholder: 'Filter vessel name or 7-digit IMO...',
    allLengths: 'All Lengths',
    allSources: 'All Sources',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'Live AIS',
    scanFleetBtn: 'Refresh',
    scanningFleet: 'Scanning...',
    pickVesselBtn: 'Pick & 3D',
    noCompanies: 'No matching official GLEIF companies found.',
    noVessels: 'No matching live IMO vessels found.',
    selectCompanyFirst: 'Select a shipping company from 01 · Select Company to browse its real fleet.',
    resultsUnit: 'records',
  },
  el: {
    tabGleif: '01 · Επιλογή Εταιρείας',
    tabFleet: '02 · Πραγματικός Στόλος',
    tabManual: '03 · Χειροκίνητα',
    searchPlaceholder: 'Αναζήτηση εταιρείας (Attica, Maersk, MSC, DFDS...)',
    searchBtn: 'Αναζήτηση',
    searching: 'Αναζήτηση...',
    allCountries: 'Όλες οι χώρες',
    selectCompanyBtn: 'Επιλογή',
    selectedBadge: 'ΕΝΕΡΓΟ',
    vesselFilterPlaceholder: 'Φίλτρο ονόματος πλοίου ή IMO...',
    allLengths: 'Όλα τα μήκη',
    allSources: 'Όλες οι πηγές',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'Live AIS',
    scanFleetBtn: 'Ανανέωση',
    scanningFleet: 'Σάρωση...',
    pickVesselBtn: 'Επιλογή & 3D',
    noCompanies: 'Δεν βρέθηκαν εταιρείες GLEIF.',
    noVessels: 'Δεν βρέθηκαν ζωντανά πλοία IMO.',
    selectCompanyFirst: 'Επιλέξτε πρώτα μια ναυτιλιακή εταιρεία από την καρτέλα 01.',
    resultsUnit: 'εγγραφές',
  },
  fr: {
    tabGleif: '01 · Armateur (GLEIF)',
    tabFleet: '02 · Flotte Réelle',
    tabManual: '03 · Manuel',
    searchPlaceholder: 'Rechercher un armateur (CMA CGM, Maersk, MSC, DFDS...)',
    searchBtn: 'Chercher',
    searching: 'Recherche...',
    allCountries: 'Tous les pays',
    selectCompanyBtn: 'Choisir',
    selectedBadge: 'ACTIF',
    vesselFilterPlaceholder: 'Filtrer par nom de navire ou IMO...',
    allLengths: 'Toutes longueurs',
    allSources: 'Toutes sources',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'AIS Direct',
    scanFleetBtn: 'Actualiser',
    scanningFleet: 'Scan...',
    pickVesselBtn: 'Choisir & 3D',
    noCompanies: 'Aucune compagnie GLEIF correspondante.',
    noVessels: 'Aucun navire IMO correspondant.',
    selectCompanyFirst: 'Sélectionnez d’abord un armateur dans l’onglet 01.',
    resultsUnit: 'résultats',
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

  const [activeTab, setActiveTab] = useState<CompanyPanelTab>(
    activeCompany ? 'fleet' : 'gleif'
  );
  const [gleifQuery, setGleifQuery] = useState<string>('');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [gleifLoading, setGleifLoading] = useState<boolean>(false);
  const [gleifCompanies, setGleifCompanies] = useState<LiveGleifCompanyItem[]>([]);

  const [fleetLoading, setFleetLoading] = useState<boolean>(false);
  const [liveFleetVessels, setLiveFleetVessels] = useState<LiveFleetVesselItem[]>([]);
  const [vesselQuery, setVesselQuery] = useState<string>('');
  const [minLoaFilter, setMinLoaFilter] = useState<number>(0);
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'WIKIDATA' | 'AIS'>('ALL');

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
      // Offline safe fallback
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
      // Offline safe fallback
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

  const filteredCompanies = useMemo(() => {
    return gleifCompanies.filter((item) => {
      if (countryFilter !== 'ALL' && item.country !== countryFilter) return false;
      return true;
    });
  }, [gleifCompanies, countryFilter]);

  const filteredVessels = useMemo(() => {
    const q = vesselQuery.trim().toLowerCase();
    return liveFleetVessels.filter((v) => {
      if (q && !v.name.toLowerCase().includes(q) && !v.imo.includes(q) && !v.mmsi.includes(q)) {
        return false;
      }
      if (minLoaFilter > 0 && (v.loaMeters ?? 0) < minLoaFilter) {
        return false;
      }
      if (sourceFilter === 'WIKIDATA' && !v.source.toLowerCase().includes('wikidata')) {
        return false;
      }
      if (sourceFilter === 'AIS' && !v.source.toLowerCase().includes('ais')) {
        return false;
      }
      return true;
    });
  }, [liveFleetVessels, vesselQuery, minLoaFilter, sourceFilter]);

  const handleSelectGleifCompany = (item: LiveGleifCompanyItem) => {
    const existing = companies.find(
      (c) => c.legalName.toLowerCase() === item.legalName.toLowerCase()
    );
    if (existing) {
      onSelectCompany(existing.companyId);
      setActiveTab('fleet');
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
    setActiveTab('fleet');
    onNotify?.(tf('fleet-company-created-toast', { name: created.legalName }));
    void fetchLiveFleet(created.legalName);
  };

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
    setActiveTab('fleet');
    onNotify?.(tf('fleet-company-created-toast', { name: created.legalName }));
  };

  return (
    <section
      data-testid="fleet-company-profile-bar"
      className="caelus-panel"
      style={{
        padding: '12px',
        background: '#05080F',
        border: '1px solid #222222',
        borderRadius: '0px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      {/* Header Row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Building2 size={14} color="#38BDF8" />
          <span className="caelus-label-xs">{tf('fleet-company-heading')}</span>
        </div>
        <button
          type="button"
          data-testid="fleet-new-company-btn"
          className={activeTab === 'manual' ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
          onClick={() => setActiveTab((prev) => (prev === 'manual' ? 'gleif' : 'manual'))}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 8px',
            fontSize: '10.5px',
            borderRadius: '0px',
          }}
        >
          <Plus size={11} />
          <span>{tf('fleet-company-new-btn')}</span>
        </button>
      </div>

      {/* Active Company Selector Strip */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span
          data-testid="fleet-company-brand-swatch"
          aria-hidden="true"
          style={{
            width: '26px',
            height: '26px',
            borderRadius: '0px',
            border: '1px solid #334155',
            background: activeCompany?.brandColorHex ?? '#0B1426',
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
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          ) : null}
        </span>

        <select
          aria-label={tf('fleet-company-select-aria')}
          data-testid="fleet-company-select"
          className="caelus-input"
          value={activeCompany?.companyId ?? ''}
          onChange={(e) => {
            onSelectCompany(e.target.value);
            if (e.target.value) setActiveTab('fleet');
          }}
          style={{ flex: 1, fontSize: '12px', fontWeight: 600, height: '30px', padding: '0 8px', borderRadius: '0px' }}
        >
          {companies.length === 0 ? (
            <option value="">{tf('fleet-company-none')}</option>
          ) : (
            companies.map((c) => (
              <option key={c.companyId} value={c.companyId}>
                {`${c.legalName} (${c.homePortUnLocode})`}
              </option>
            ))
          )}
        </select>

        {activeCompany && (
          <span
            className="caelus-telemetry-num"
            style={{
              fontSize: '10px',
              fontWeight: 700,
              color: '#FFFFFF',
              padding: '4px 7px',
              border: '1px solid #334155',
              background: '#0A101D',
              flexShrink: 0,
            }}
          >
            {activeCompany.homePortUnLocode}
          </span>
        )}
      </div>

      {/* 3-Tab Clean Segmented Switcher */}
      <div
        role="tablist"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          border: '1px solid #262626',
          background: '#000000',
        }}
      >
        {(
          [
            { id: 'gleif', label: copy.tabGleif },
            { id: 'fleet', label: `${copy.tabFleet} (${liveFleetVessels.length})` },
            { id: 'manual', label: copy.tabManual },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              style={{
                padding: '7px 6px',
                fontSize: '10.5px',
                fontWeight: 700,
                border: 'none',
                borderRight: tab.id !== 'manual' ? '1px solid #262626' : 'none',
                background: isActive ? '#FFFFFF' : '#000000',
                color: isActive ? '#000000' : '#94A3B8',
                cursor: 'pointer',
                borderRadius: '0px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 01: Live GLEIF Official Maritime Companies with Search & Country Filter */}
      {activeTab === 'gleif' && (
        <div
          data-testid="fleet-gleif-company-picker"
          style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}
        >
          {/* Search + Country Filter Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 96px auto', gap: '6px' }}>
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
              style={{ fontSize: '11.5px', height: '30px', borderRadius: '0px', minWidth: 0 }}
            />
            <select
              aria-label={copy.allCountries}
              className="caelus-input caelus-telemetry-num"
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              style={{ fontSize: '11px', height: '30px', padding: '0 6px', borderRadius: '0px' }}
            >
              {COUNTRY_FILTER_OPTIONS.map((code) => (
                <option key={code} value={code}>
                  {code === 'ALL' ? copy.allCountries : code}
                </option>
              ))}
            </select>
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

          {/* Quick Operator Filter Chips */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
            {QUICK_OPERATORS.map((op) => (
              <button
                key={op}
                type="button"
                onClick={() => {
                  setGleifQuery(op);
                  setCountryFilter('ALL');
                  void fetchLiveCompanies(op);
                }}
                style={{
                  padding: '2px 7px',
                  fontSize: '10px',
                  fontWeight: 600,
                  border: '1px solid #262626',
                  background: gleifQuery.toLowerCase() === op.toLowerCase() ? '#1E293B' : '#000000',
                  color: '#CBD5E1',
                  cursor: 'pointer',
                  borderRadius: '0px',
                }}
              >
                {op}
              </button>
            ))}
          </div>

          {/* Results Counter */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10px', color: '#94A3B8' }}>
            <span className="caelus-telemetry-num">{`${filteredCompanies.length} ${copy.resultsUnit}`}</span>
            <span className="caelus-telemetry-num">{'GLEIF LEI'}</span>
          </div>

          {/* Clean Company List */}
          {filteredCompanies.length > 0 ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                border: '1px solid #222222',
                maxHeight: '220px',
                overflowY: 'auto',
              }}
            >
              {filteredCompanies.slice(0, 80).map((item) => {
                const isSelected = activeCompany?.legalName.toLowerCase() === item.legalName.toLowerCase();
                return (
                  <div
                    key={item.lei}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '6px 8px',
                      borderBottom: '1px solid #1A2233',
                      background: isSelected ? '#0F1B2E' : '#070B14',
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
                      className={isSelected ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
                      onClick={() => handleSelectGleifCompany(item)}
                      style={{
                        padding: '3px 9px',
                        fontSize: '10.5px',
                        borderRadius: '0px',
                        border: '1px solid #334155',
                        flexShrink: 0,
                      }}
                    >
                      {isSelected ? copy.selectedBadge : copy.selectCompanyBtn}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            !gleifLoading && (
              <div style={{ fontSize: '11px', color: '#94A3B8', padding: '8px 0' }}>{copy.noCompanies}</div>
            )
          )}
        </div>
      )}

      {/* TAB 02: Real Fleet Vessels with Name/IMO, Length, and Source Filters */}
      {activeTab === 'fleet' && (
        <div
          data-testid="fleet-live-company-vessels"
          style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}
        >
          {!activeCompany ? (
            <div style={{ fontSize: '11.5px', color: '#94A3B8', padding: '8px 2px' }}>
              {copy.selectCompanyFirst}
            </div>
          ) : (
            <>
              {/* Filter Bar: Name/IMO + Min Length + Source + Refresh */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Filter size={11} color="#94A3B8" />
                  <input
                    type="text"
                    className="caelus-input"
                    value={vesselQuery}
                    onChange={(e) => setVesselQuery(e.target.value)}
                    placeholder={copy.vesselFilterPlaceholder}
                    style={{ flex: 1, fontSize: '11.5px', height: '28px', borderRadius: '0px' }}
                  />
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
                    padding: '0 8px',
                    height: '28px',
                    fontSize: '10.5px',
                    borderRadius: '0px',
                    border: '1px solid #334155',
                  }}
                >
                  <RefreshCw size={10} />
                  <span>{fleetLoading ? copy.scanningFleet : copy.scanFleetBtn}</span>
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                <select
                  aria-label={copy.allLengths}
                  className="caelus-input caelus-telemetry-num"
                  value={String(minLoaFilter)}
                  onChange={(e) => setMinLoaFilter(Number(e.target.value))}
                  style={{ fontSize: '11px', height: '28px', padding: '0 6px', borderRadius: '0px' }}
                >
                  <option value="0">{copy.allLengths}</option>
                  <option value="50">{'50m+'}</option>
                  <option value="120">{'120m+'}</option>
                  <option value="200">{'200m+'}</option>
                </select>

                <select
                  aria-label={copy.allSources}
                  className="caelus-input"
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value as 'ALL' | 'WIKIDATA' | 'AIS')}
                  style={{ fontSize: '11px', height: '28px', padding: '0 6px', borderRadius: '0px' }}
                >
                  <option value="ALL">{copy.allSources}</option>
                  <option value="WIKIDATA">{copy.sourceWikidata}</option>
                  <option value="AIS">{copy.sourceAis}</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10px', color: '#94A3B8' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Ship size={11} color="#38BDF8" />
                  <span className="caelus-telemetry-num">{`${filteredVessels.length} / ${liveFleetVessels.length} ${copy.resultsUnit}`}</span>
                </div>
                <span className="caelus-telemetry-num">{activeCompany.shortCode || activeCompany.homePortUnLocode}</span>
              </div>

              {filteredVessels.length > 0 ? (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    border: '1px solid #222222',
                    maxHeight: '220px',
                    overflowY: 'auto',
                  }}
                >
                  {filteredVessels.slice(0, 35).map((v) => (
                    <div
                      key={v.imo}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '6px 8px',
                        borderBottom: '1px solid #1A2233',
                        background: '#070B14',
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
                          padding: '3px 9px',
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
                  <div style={{ fontSize: '11px', color: '#94A3B8', padding: '6px 0' }}>{copy.noVessels}</div>
                )
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 03: Manual Company Profile Creator (only shown when explicitly selected) */}
      {activeTab === 'manual' && (
        <form
          onSubmit={handleSubmit}
          data-testid="fleet-company-create-form"
          style={{
            paddingTop: '6px',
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
              style={{ fontSize: '12px', width: '100%', minWidth: 0, boxSizing: 'border-box', borderRadius: '0px' }}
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
              style={{ fontSize: '12px', width: '100%', minWidth: 0, boxSizing: 'border-box', borderRadius: '0px' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
            <span className="caelus-label-xs">{tf('fleet-company-home-port')}</span>
            <select
              data-testid="company-home-port-select"
              className="caelus-input caelus-telemetry-num"
              value={homePortUnLocode}
              onChange={(e) => setHomePortUnLocode(e.target.value)}
              style={{ fontSize: '12px', height: '32px', padding: '0 8px', width: '100%', minWidth: 0, boxSizing: 'border-box', borderRadius: '0px' }}
            >
              {VERIFIED_MARITIME_PORTS.slice(0, 40).map((p) => (
                <option key={p.unlocode} value={p.unlocode}>
                  {`${p.unlocode} — ${p.name}`}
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
                  border: '1px solid #334155',
                  borderRadius: '0px',
                  background: '#0B1426',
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
                style={{ flex: 1, fontSize: '11.5px', height: '30px', borderRadius: '0px' }}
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
                  border: '1px solid #334155',
                  borderRadius: '0px',
                  background: '#0B1426',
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
                style={{ flex: 1, fontSize: '11.5px', height: '30px', borderRadius: '0px' }}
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
                  borderRadius: '0px',
                }}
              >
                <Upload size={12} />
                <span>{tf('fleet-company-logo-upload')}</span>
              </button>
              {logoSha && (
                <span className="caelus-telemetry-num" style={{ fontSize: '10px', color: '#94A3B8' }}>
                  {`${t('ui.labelSha')} ${logoSha.slice(0, 10)}`}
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
                borderRadius: '0px',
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
