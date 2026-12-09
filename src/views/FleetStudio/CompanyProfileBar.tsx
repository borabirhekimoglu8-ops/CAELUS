import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  Plus,
  Upload,
  Check,
  X,
  Search,
  Ship,
  RefreshCw,
  Filter,
  Globe,
  ArrowRight,
} from 'lucide-react';
import type { CompanyProfile } from '../../contracts/fleetStudioIpc';
import { VERIFIED_MARITIME_PORTS } from '../../data/portsRegistry';
import { sha256HexSync } from '../../core/provenance';
import { useI18n } from '../../i18n';

interface LiveGleifCompanyItem {
  lei: string;
  wikidataId?: string | null;
  fleetCount?: number | null;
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

const MODAL_COPY: Record<
  'tr' | 'en' | 'el' | 'fr',
  {
    openPickerBtn: string;
    modalTitle: string;
    modalSubtitle: string;
    searchPlaceholder: string;
    searchBtn: string;
    searching: string;
    filtersHeading: string;
    countryHeading: string;
    operatorsHeading: string;
    allCountries: string;
    colCompany: string;
    colCountry: string;
    colPort: string;
    colLei: string;
    companiesHeading: string;
    fleetHeading: string;
    selectedBadge: string;
    vesselFilterPlaceholder: string;
    allLengths: string;
    allSources: string;
    sourceWikidata: string;
    sourceAis: string;
    refreshBtn: string;
    scanning: string;
    forge3dBtn: string;
    noCompanies: string;
    noVessels: string;
    pickCompanyHint: string;
    closeBtn: string;
    resetFilters: string;
    loadMoreBtn: string;
    recordsUnit: string;
    vesselsUnit: string;
  }
> = {
  tr: {
    openPickerBtn: 'Şirket & Gerçek Filo Seçiciyi Aç',
    modalTitle: 'CAELUS · RESMİ ŞİRKET & GERÇEK FİLO SEÇİCİ',
    modalSubtitle: 'GLEIF Küresel LEI Kaydı · Wikidata IMO · Fintraffic Canlı AIS',
    searchPlaceholder: 'Şirket ünvanı, armatör veya LEI kodu ara (örn. Arkas, Maersk, DFDS, Attica...)',
    searchBtn: 'GLEIF Ara',
    searching: 'Aranıyor...',
    filtersHeading: 'FİLTRELER',
    countryHeading: 'ÜLKE / BÖLGE',
    operatorsHeading: 'HIZLI ARMATÖRLER',
    allCountries: 'Tüm Ülkeler',
    colCompany: 'RESMİ ŞİRKET ÜNVANI',
    colCountry: 'ÜLKE',
    colPort: 'LİMAN',
    colLei: 'LEI',
    companiesHeading: '01 · RESMİ DENİZCİLİK ŞİRKETLERİ',
    fleetHeading: '02 · SEÇİLİ ŞİRKETİN GERÇEK FİLOSU',
    selectedBadge: 'SEÇİLİ',
    vesselFilterPlaceholder: 'Gemi adı, 7 haneli IMO veya MMSI filtrele...',
    allLengths: 'Tüm Boylar',
    allSources: 'Tüm Kaynaklar',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'Canlı AIS',
    refreshBtn: 'Yenile',
    scanning: 'Taranıyor...',
    forge3dBtn: '3B ÜRET',
    noCompanies: 'Filtreye uygun resmi GLEIF şirketi bulunamadı.',
    noVessels: 'Bu filtrede canlı IMO gemisi bulunamadı.',
    pickCompanyHint: 'Orta tablodan bir denizcilik şirketine tıklayın; gerçek filosu burada anında listelenecektir.',
    closeBtn: 'Kapat',
    resetFilters: 'Sıfırla',
    loadMoreBtn: 'Daha Fazla Göster (+150)',
    recordsUnit: 'şirket',
    vesselsUnit: 'gemi',
  },
  en: {
    openPickerBtn: 'Open Company & Real Fleet Picker',
    modalTitle: 'CAELUS · OFFICIAL COMPANY & REAL FLEET PICKER',
    modalSubtitle: 'GLEIF Global LEI Registry · Wikidata IMO · Fintraffic Live AIS',
    searchPlaceholder: 'Search maritime operator, company name, or LEI (e.g. Maersk, Arkas, DFDS...)',
    searchBtn: 'Search GLEIF',
    searching: 'Searching...',
    filtersHeading: 'FILTERS',
    countryHeading: 'COUNTRY / REGION',
    operatorsHeading: 'QUICK OPERATORS',
    allCountries: 'All Countries',
    colCompany: 'OFFICIAL LEGAL NAME',
    colCountry: 'COUNTRY',
    colPort: 'PORT',
    colLei: 'LEI',
    companiesHeading: '01 · OFFICIAL MARITIME COMPANIES',
    fleetHeading: '02 · REAL FLEET VESSELS',
    selectedBadge: 'ACTIVE',
    vesselFilterPlaceholder: 'Filter by vessel name, 7-digit IMO, or MMSI...',
    allLengths: 'All Lengths',
    allSources: 'All Sources',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'Live AIS',
    refreshBtn: 'Refresh',
    scanning: 'Scanning...',
    forge3dBtn: 'FORGE 3D',
    noCompanies: 'No matching official GLEIF companies found.',
    noVessels: 'No live IMO vessels match this filter.',
    pickCompanyHint: 'Click any maritime company in the center table to inspect its real fleet here.',
    closeBtn: 'Close',
    resetFilters: 'Reset',
    loadMoreBtn: 'Show More (+150)',
    recordsUnit: 'companies',
    vesselsUnit: 'vessels',
  },
  el: {
    openPickerBtn: 'Άνοιγμα Επιλογέα Εταιρείας & Στόλου',
    modalTitle: 'CAELUS · ΕΠΙΛΟΓΕΑΣ ΕΤΑΙΡΕΙΩΝ & ΠΡΑΓΜΑΤΙΚΟΥ ΣΤΟΛΟΥ',
    modalSubtitle: 'GLEIF Global LEI · Wikidata IMO · Fintraffic Live AIS',
    searchPlaceholder: 'Αναζήτηση ναυτιλιακής εταιρείας ή LEI (π.χ. Attica, Maersk, DFDS...)',
    searchBtn: 'Αναζήτηση',
    searching: 'Αναζήτηση...',
    filtersHeading: 'ΦΙΛΤΡΑ',
    countryHeading: 'ΧΩΡΑ / ΠΕΡΙΟΧΗ',
    operatorsHeading: 'ΓΡΗΓΟΡΕΣ ΕΤΑΙΡΕΙΕΣ',
    allCountries: 'Όλες οι χώρες',
    colCompany: 'ΕΠΩΝΥΜΙΑ ΕΤΑΙΡΕΙΑΣ',
    colCountry: 'ΧΩΡΑ',
    colPort: 'ΛΙΜΑΝΙ',
    colLei: 'LEI',
    companiesHeading: '01 · ΕΠΙΣΗΜΕΣ ΝΑΥΤΙΛΙΑΚΕΣ ΕΤΑΙΡΕΙΕΣ',
    fleetHeading: '02 · ΠΡΑΓΜΑΤΙΚΟΣ ΣΤΟΛΟΣ',
    selectedBadge: 'ΕΝΕΡΓΟ',
    vesselFilterPlaceholder: 'Φίλτρο ονόματος πλοίου, IMO ή MMSI...',
    allLengths: 'Όλα τα μήκη',
    allSources: 'Όλες οι πηγές',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'Live AIS',
    refreshBtn: 'Ανανέωση',
    scanning: 'Σάρωση...',
    forge3dBtn: '3D ΜΟΝΤΕΛΟ',
    noCompanies: 'Δεν βρέθηκαν εταιρείες GLEIF.',
    noVessels: 'Δεν βρέθηκαν πλοία IMO.',
    pickCompanyHint: 'Επιλέξτε μια εταιρεία από τον κεντρικό πίνακα για να δείτε τον στόλο της.',
    closeBtn: 'Κλείσιμο',
    resetFilters: 'Επαναφορά',
    loadMoreBtn: 'Εμφάνιση περισσότερων (+150)',
    recordsUnit: 'εταιρείες',
    vesselsUnit: 'πλοία',
  },
  fr: {
    openPickerBtn: 'Ouvrir le Sélecteur Armateur & Flotte',
    modalTitle: 'CAELUS · SÉLECTEUR OFFICIEL ARMATEUR & FLOTTE RÉELLE',
    modalSubtitle: 'Registre GLEIF LEI · Wikidata IMO · Fintraffic AIS Direct',
    searchPlaceholder: 'Rechercher un armateur ou code LEI (ex. CMA CGM, Maersk, DFDS...)',
    searchBtn: 'Chercher GLEIF',
    searching: 'Recherche...',
    filtersHeading: 'FILTRES',
    countryHeading: 'PAYS / RÉGION',
    operatorsHeading: 'ARMATEURS RAPIDES',
    allCountries: 'Tous les pays',
    colCompany: 'RAISON SOCIALE OFFICIELLE',
    colCountry: 'PAYS',
    colPort: 'PORT',
    colLei: 'LEI',
    companiesHeading: '01 · COMPAGNIES MARITIMES OFFICIELLES',
    fleetHeading: '02 · FLOTTE RÉELLE DU COMPTE',
    selectedBadge: 'ACTIF',
    vesselFilterPlaceholder: 'Filtrer par nom de navire, IMO ou MMSI...',
    allLengths: 'Toutes longueurs',
    allSources: 'Toutes sources',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'AIS Direct',
    refreshBtn: 'Actualiser',
    scanning: 'Scan...',
    forge3dBtn: 'FORGER 3D',
    noCompanies: 'Aucune compagnie GLEIF correspondante.',
    noVessels: 'Aucun navire IMO correspondant.',
    pickCompanyHint: 'Cliquez sur une compagnie au centre pour afficher sa flotte réelle ici.',
    closeBtn: 'Fermer',
    resetFilters: 'Réinitialiser',
    loadMoreBtn: 'Afficher plus (+150)',
    recordsUnit: 'compagnies',
    vesselsUnit: 'navires',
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
  onCompanyLogoResolved?: (companyId: string, logoUrl: string) => void;
  onNotify?: (msg: string) => void;
}

export const CompanyProfileBar: React.FC<CompanyProfileBarProps> = ({
  companies,
  activeCompany,
  onSelectCompany,
  onCreateCompany,
  onSelectLiveVesselImo,
  onCompanyLogoResolved,
  onNotify,
}) => {
  const { tf, t, locale } = useI18n();
  const pickerLocale: 'tr' | 'en' | 'el' | 'fr' =
    locale.startsWith('en') ? 'en' : locale.startsWith('el') ? 'el' : locale.startsWith('fr') ? 'fr' : 'tr';
  const copy = MODAL_COPY[pickerLocale];

  const [pickerOpen, setPickerOpen] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);

  const [gleifQuery, setGleifQuery] = useState<string>('');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [visibleCompaniesCount, setVisibleCompaniesCount] = useState<number>(150);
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

  const fetchLiveFleet = async (
    companyName: string,
    targetCompanyId?: string,
    wikidataId?: string | null
  ) => {
    if (typeof fetch !== 'function' || !companyName.trim()) return;
    setFleetLoading(true);
    try {
      const qidParam = wikidataId ? `&qid=${encodeURIComponent(wikidataId)}` : '';
      const resp = await fetch(
        `/api/v1/fleet/companies/vessels?company=${encodeURIComponent(companyName.trim())}${qidParam}`
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          vessels?: LiveFleetVesselItem[];
          companyLogoUrl?: string | null;
        };
        if (Array.isArray(data.vessels)) {
          setLiveFleetVessels(data.vessels);
        }
        const resolvedCid = targetCompanyId ?? activeCompany?.companyId;
        if (data.companyLogoUrl && resolvedCid) {
          onCompanyLogoResolved?.(resolvedCid, data.companyLogoUrl);
        }
      }
    } catch {
      // Offline safe fallback
    } finally {
      setFleetLoading(false);
    }
  };

  useEffect(() => {
    if (!pickerOpen) return;
    if (gleifCompanies.length === 0) {
      void fetchLiveCompanies(gleifQuery);
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPickerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen]);

  useEffect(() => {
    if (activeCompany?.legalName) {
      void fetchLiveFleet(activeCompany.legalName);
    } else {
      setLiveFleetVessels([]);
    }
  }, [activeCompany?.legalName]);

  const countryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of gleifCompanies) {
      map.set(c.country, (map.get(c.country) ?? 0) + 1);
    }
    return map;
  }, [gleifCompanies]);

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
      void fetchLiveFleet(existing.legalName, existing.companyId, item.wikidataId);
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
    onNotify?.(tf('fleet-company-created-toast', { name: created.legalName }));
    void fetchLiveFleet(created.legalName, created.companyId, item.wikidataId);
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
    setCreating(false);
    onNotify?.(tf('fleet-company-created-toast', { name: created.legalName }));
  };

  const modalNode =
    pickerOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={copy.modalTitle}
            data-testid="fleet-company-picker-modal"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1400,
              background: 'rgba(0, 0, 0, 0.82)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setPickerOpen(false);
            }}
          >
            <div
              style={{
                width: 'min(1360px, 94vw)',
                height: 'min(820px, 86vh)',
                background: '#000000',
                border: '1px solid #334155',
                borderRadius: '0px',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                color: '#FFFFFF',
              }}
            >
              {/* Modal Header */}
              <div
                style={{
                  padding: '14px 18px',
                  borderBottom: '1px solid #262626',
                  background: '#05080F',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Globe size={15} color="#38BDF8" />
                    <span className="caelus-telemetry-num" style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '0.08em' }}>
                      {copy.modalTitle}
                    </span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '2px' }}>
                    {copy.modalSubtitle}
                  </div>
                </div>
                <button
                  type="button"
                  className="caelus-btn-ghost"
                  onClick={() => setPickerOpen(false)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 12px',
                    fontSize: '11px',
                    borderRadius: '0px',
                    border: '1px solid #334155',
                  }}
                >
                  <X size={13} />
                  <span>{copy.closeBtn}</span>
                </button>
              </div>

              {/* Global Search Bar */}
              <div
                style={{
                  padding: '10px 18px',
                  borderBottom: '1px solid #262626',
                  background: '#070B14',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <Search size={14} color="#38BDF8" />
                <input
                  type="text"
                  autoFocus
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
                  style={{ flex: 1, fontSize: '13px', height: '36px', borderRadius: '0px' }}
                />
                <button
                  type="button"
                  data-testid="fleet-gleif-search-btn"
                  className="caelus-btn-primary"
                  disabled={gleifLoading}
                  onClick={() => void fetchLiveCompanies(gleifQuery)}
                  style={{
                    padding: '0 16px',
                    height: '36px',
                    fontSize: '12px',
                    fontWeight: 700,
                    borderRadius: '0px',
                  }}
                >
                  {gleifLoading ? copy.searching : copy.searchBtn}
                </button>
                {(gleifQuery || countryFilter !== 'ALL') && (
                  <button
                    type="button"
                    className="caelus-btn-ghost"
                    onClick={() => {
                      setGleifQuery('');
                      setCountryFilter('ALL');
                      void fetchLiveCompanies('');
                    }}
                    style={{
                      padding: '0 12px',
                      height: '36px',
                      fontSize: '11.5px',
                      borderRadius: '0px',
                      border: '1px solid #334155',
                    }}
                  >
                    {copy.resetFilters}
                  </button>
                )}
              </div>

              {/* 3-Column Palantir Foundry x VesselsValue Split Body */}
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: 'grid',
                  gridTemplateColumns: '210px minmax(0, 1.15fr) minmax(360px, 0.95fr)',
                }}
              >
                {/* COL 1: Facet Filter Sidebar */}
                <aside
                  style={{
                    borderRight: '1px solid #262626',
                    background: '#03060C',
                    padding: '12px',
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Filter size={12} color="#38BDF8" />
                    <span className="caelus-label-xs">{copy.filtersHeading}</span>
                  </div>

                  {/* Country Facets */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '10px', fontWeight: 700, color: '#64748B', letterSpacing: '0.1em' }}>
                      {copy.countryHeading}
                    </span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      {COUNTRY_FILTER_OPTIONS.map((code) => {
                        const active = countryFilter === code;
                        const count = code === 'ALL' ? gleifCompanies.length : (countryCounts.get(code) ?? 0);
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => setCountryFilter(code)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '5px 8px',
                              fontSize: '11px',
                              fontWeight: active ? 700 : 500,
                              border: 'none',
                              borderLeft: active ? '2px solid #38BDF8' : '2px solid transparent',
                              background: active ? '#0F1B2E' : 'transparent',
                              color: active ? '#FFFFFF' : '#94A3B8',
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <span>{code === 'ALL' ? copy.allCountries : code}</span>
                            <span className="caelus-telemetry-num" style={{ fontSize: '10px', color: '#64748B' }}>
                              {String(count)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quick Operators Facets */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', borderTop: '1px solid #1E293B', paddingTop: '10px' }}>
                    <span style={{ fontSize: '10px', fontWeight: 700, color: '#64748B', letterSpacing: '0.1em' }}>
                      {copy.operatorsHeading}
                    </span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      {QUICK_OPERATORS.map((op) => {
                        const active = gleifQuery.toLowerCase() === op.toLowerCase();
                        return (
                          <button
                            key={op}
                            type="button"
                            onClick={() => {
                              setGleifQuery(op);
                              setCountryFilter('ALL');
                              void fetchLiveCompanies(op);
                            }}
                            style={{
                              padding: '4px 8px',
                              fontSize: '11px',
                              fontWeight: active ? 700 : 500,
                              border: 'none',
                              borderLeft: active ? '2px solid #FFFFFF' : '2px solid transparent',
                              background: active ? '#1E293B' : 'transparent',
                              color: active ? '#FFFFFF' : '#CBD5E1',
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            {op}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </aside>

                {/* COL 2: Wide Official GLEIF Maritime Companies Table */}
                <div
                  data-testid="fleet-gleif-company-picker"
                  style={{
                    borderRight: '1px solid #262626',
                    display: 'flex',
                    flexDirection: 'column',
                    minHeight: 0,
                  }}
                >
                  <div
                    style={{
                      padding: '10px 14px',
                      borderBottom: '1px solid #262626',
                      background: '#05080F',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span className="caelus-label-xs">{copy.companiesHeading}</span>
                    <span className="caelus-telemetry-num" style={{ fontSize: '11px', color: '#38BDF8' }}>
                      {`${filteredCompanies.length} ${copy.recordsUnit}`}
                    </span>
                  </div>

                  {/* Table Column Header */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) 56px 68px 110px',
                      gap: '8px',
                      padding: '7px 14px',
                      borderBottom: '1px solid #1E293B',
                      background: '#0A101D',
                      fontSize: '10px',
                      fontWeight: 700,
                      color: '#64748B',
                      letterSpacing: '0.08em',
                    }}
                  >
                    <span>{copy.colCompany}</span>
                    <span>{copy.colCountry}</span>
                    <span>{copy.colPort}</span>
                    <span>{copy.colLei}</span>
                  </div>

                  {/* Table Body */}
                  <div style={{ flex: 1, overflowY: 'auto' }}>
                    {filteredCompanies.length > 0 ? (
                      <>
                        {filteredCompanies.slice(0, visibleCompaniesCount).map((item) => {
                          const isSelected = activeCompany?.legalName.toLowerCase() === item.legalName.toLowerCase();
                          return (
                            <button
                              key={item.lei}
                              type="button"
                              onClick={() => handleSelectGleifCompany(item)}
                              style={{
                                width: '100%',
                                display: 'grid',
                                gridTemplateColumns: 'minmax(0, 1fr) 56px 68px 110px',
                                gap: '8px',
                                alignItems: 'center',
                                padding: '10px 14px',
                                border: 'none',
                                borderBottom: '1px solid #161E2E',
                                borderLeft: isSelected ? '3px solid #38BDF8' : '3px solid transparent',
                                background: isSelected ? '#0F1B2E' : '#000000',
                                color: '#FFFFFF',
                                cursor: 'pointer',
                                textAlign: 'left',
                                fontSize: '12px',
                              }}
                            >
                              <span style={{ fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {item.legalName}
                              </span>
                              <span className="caelus-telemetry-num" style={{ fontSize: '11px', color: '#CBD5E1' }}>
                                {item.country}
                              </span>
                              <span className="caelus-telemetry-num" style={{ fontSize: '11px', color: '#38BDF8' }}>
                                {item.homePortUnLocode}
                              </span>
                              <span
                                className="caelus-telemetry-num"
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: item.fleetCount ? 700 : 400,
                                  color: item.fleetCount ? '#10B981' : '#64748B',
                                }}
                              >
                                {item.fleetCount ? `${item.fleetCount} ${copy.vesselsUnit}` : `${item.lei.slice(0, 10)}…`}
                              </span>
                            </button>
                          );
                        })}
                        {filteredCompanies.length > visibleCompaniesCount && (
                          <div style={{ padding: '10px 14px', textAlign: 'center', background: '#05080F' }}>
                            <button
                              type="button"
                              className="caelus-btn-ghost"
                              onClick={() => setVisibleCompaniesCount((c) => c + 150)}
                              style={{
                                padding: '6px 14px',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                borderRadius: '0px',
                                border: '1px solid #334155',
                              }}
                            >
                              {`${copy.loadMoreBtn} (${filteredCompanies.length - visibleCompaniesCount})`}
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      !gleifLoading && (
                        <div style={{ padding: '24px 14px', fontSize: '12px', color: '#94A3B8' }}>
                          {copy.noCompanies}
                        </div>
                      )
                    )}
                  </div>
                </div>

                {/* COL 3: Selected Company Real Fleet Inspector */}
                <div
                  data-testid="fleet-live-company-vessels"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    minHeight: 0,
                    background: '#05080F',
                  }}
                >
                  <div
                    style={{
                      padding: '10px 14px',
                      borderBottom: '1px solid #262626',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      <Ship size={13} color="#38BDF8" />
                      <span className="caelus-label-xs" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {copy.fleetHeading}
                      </span>
                    </div>
                    {activeCompany && (
                      <button
                        type="button"
                        className="caelus-btn-ghost"
                        disabled={fleetLoading}
                        onClick={() => void fetchLiveFleet(activeCompany.legalName)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '3px 8px',
                          fontSize: '10.5px',
                          borderRadius: '0px',
                          border: '1px solid #334155',
                        }}
                      >
                        <RefreshCw size={10} />
                        <span>{fleetLoading ? copy.scanning : copy.refreshBtn}</span>
                      </button>
                    )}
                  </div>

                  {!activeCompany ? (
                    <div style={{ padding: '28px 18px', fontSize: '12.5px', color: '#94A3B8', lineHeight: 1.6 }}>
                      {copy.pickCompanyHint}
                    </div>
                  ) : (
                    <>
                      {/* Active Company Banner + Fleet Filters */}
                      <div
                        style={{
                          padding: '10px 14px',
                          borderBottom: '1px solid #1E293B',
                          background: '#0A101D',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            {activeCompany.logoDataUrl && (
                              <img
                                src={activeCompany.logoDataUrl}
                                alt={activeCompany.legalName}
                                style={{
                                  width: '26px',
                                  height: '26px',
                                  objectFit: 'contain',
                                  background: '#FFFFFF',
                                  padding: '2px',
                                  border: '1px solid #334155',
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {activeCompany.legalName}
                            </span>
                          </div>
                          <span className="caelus-telemetry-num" style={{ fontSize: '10.5px', color: '#38BDF8', flexShrink: 0 }}>
                            {`${filteredVessels.length} ${copy.vesselsUnit}`}
                          </span>
                        </div>

                        <input
                          type="text"
                          className="caelus-input"
                          value={vesselQuery}
                          onChange={(e) => setVesselQuery(e.target.value)}
                          placeholder={copy.vesselFilterPlaceholder}
                          style={{ fontSize: '11.5px', height: '30px', borderRadius: '0px' }}
                        />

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
                      </div>

                      {/* Real Fleet List */}
                      <div style={{ flex: 1, overflowY: 'auto' }}>
                        {filteredVessels.length > 0 ? (
                          filteredVessels.slice(0, 40).map((v) => (
                            <div
                              key={v.imo}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                padding: '10px 14px',
                                borderBottom: '1px solid #161E2E',
                                background: '#05080F',
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {v.name}
                                </div>
                                <div className="caelus-telemetry-num" style={{ fontSize: '10.5px', color: '#94A3B8', marginTop: '2px' }}>
                                  {`IMO ${v.imo}${v.mmsi ? ` · MMSI ${v.mmsi}` : ''}${v.loaMeters ? ` · ${v.loaMeters}m` : ''}`}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="caelus-btn-primary"
                                onClick={() => {
                                  onSelectLiveVesselImo?.(v.imo, v.name);
                                  setPickerOpen(false);
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '6px 11px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  borderRadius: '0px',
                                  flexShrink: 0,
                                }}
                              >
                                <span>{copy.forge3dBtn}</span>
                                <ArrowRight size={11} />
                              </button>
                            </div>
                          ))
                        ) : (
                          !fleetLoading && (
                            <div style={{ padding: '20px 14px', fontSize: '12px', color: '#94A3B8' }}>
                              {copy.noVessels}
                            </div>
                          )
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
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
        {/* Clean Sidebar Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Building2 size={14} color="#38BDF8" />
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
              padding: '4px 8px',
              fontSize: '10.5px',
              borderRadius: '0px',
            }}
          >
            {creating ? <X size={11} /> : <Plus size={11} />}
            <span>{creating ? tf('btn-close') : tf('fleet-company-new-btn')}</span>
          </button>
        </div>

        {/* Compact Active Company Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            data-testid="fleet-company-brand-swatch"
            aria-hidden="true"
            style={{
              width: '28px',
              height: '28px',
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
            onChange={(e) => onSelectCompany(e.target.value)}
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

        {/* Single Prominent Button to Open Wide 3-Column Modal */}
        <button
          type="button"
          data-testid="fleet-open-picker-modal-btn"
          className="caelus-btn-primary"
          onClick={() => setPickerOpen(true)}
          style={{
            width: '100%',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            padding: '9px 12px',
            fontSize: '11.5px',
            fontWeight: 700,
            letterSpacing: '0.04em',
            borderRadius: '0px',
          }}
        >
          <Globe size={13} />
          <span>{copy.openPickerBtn}</span>
        </button>

        {/* Optional Manual Company Creator (only shown when "+ Yeni Şirket" clicked) */}
        {creating && (
          <form
            onSubmit={handleSubmit}
            data-testid="fleet-company-create-form"
            style={{
              paddingTop: '10px',
              borderTop: '1px solid #262626',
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
      {modalNode}
    </>
  );
};
