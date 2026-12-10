import React, { useEffect, useMemo, useRef, useState } from 'react';
import { VesselPhotoThumb } from './VesselPhotoThumb';
import { createPortal } from 'react-dom';
import {
  Building2,
  X,
  Search,
  Ship,
  RefreshCw,
  Filter,
  Globe,
  ArrowRight,
  Upload,
  Check,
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
  'İDO',
  'Turyol',
  'Dodekanisos Seaways',
  'Yeşil Marmaris',
  'BUDO',
  'GESTAŞ',
  'İZDENİZ',
  'Seajets',
  'Blue Star Ferries',
  'Hellenic Seaways',
  'MSC',
  'Maersk',
  'CMA CGM',
  'Arkas',
  'DFDS',
  'Stena Line',
  'Tallink',
  'Viking Line',
  'Grimaldi',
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
  'US',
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
    colFleetOrLei: string;
    companiesHeading: string;
    fleetHeading: string;
    vesselFilterPlaceholder: string;
    allLengths: string;
    allSources: string;
    sourceWikidata: string;
    sourceAis: string;
    refreshBtn: string;
    scanning: string;
    forge3dBtn: string;
    photoChecking: string;
    photoNone: string;
    photoVerified: string;
    noCompanies: string;
    noVessels: string;
    pickCompanyHint: string;
    closeBtn: string;
    resetFilters: string;
    loadMoreLocal: string;
    loadNextPage: string;
    recordsUnit: string;
    vesselsUnit: string;
  }
> = {
  tr: {
    openPickerBtn: 'RESMİ ŞİRKET & GERÇEK FİLO SEÇ',
    modalTitle: 'CAELUS · RESMİ ŞİRKET VE GERÇEK FİLO DİZİNİ',
    modalSubtitle: 'GLEIF KÜRESEL LEI · WİKİDATA AKTİF IMO FİLOLARI · FINTRAFFIC CANLI AIS',
    searchPlaceholder: 'Şirket ünvanı, armatör veya LEI ara (Arkas, Maersk, MSC, Stena, DFDS...)',
    searchBtn: 'ARA',
    searching: 'ARANIYOR...',
    filtersHeading: 'FİLTRELER',
    countryHeading: 'ÜLKE / BAYRAK',
    operatorsHeading: 'ARMATÖR KISAYOLLARI',
    allCountries: 'Tümü',
    colCompany: 'RESMİ ŞİRKET ÜNVANI',
    colCountry: 'ÜLKE',
    colPort: 'LİMAN',
    colFleetOrLei: 'FİLO / LEI',
    companiesHeading: '01 · RESMİ DENİZCİLİK ŞİRKETLERİ',
    fleetHeading: '02 · GERÇEK FİLO GEMİLERİ',
    vesselFilterPlaceholder: 'Gemi adı, 7 haneli IMO veya MMSI ara...',
    allLengths: 'Tüm Boylar',
    allSources: 'Tüm Kaynaklar',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'Canlı AIS',
    refreshBtn: 'YENİLE',
    scanning: 'TARANIYOR...',
    forge3dBtn: '3B ÜRET',
    photoChecking: 'Fotoğraf aranıyor…',
    photoNone: 'Doğrulanmış fotoğraf yok',
    photoVerified: 'IMO ile doğrulandı',
    noCompanies: 'Bu filtrede resmi GLEIF şirketi bulunamadı.',
    noVessels: 'Bu şirket için kamuya açık IMO filo kaydı bulunamadı.',
    pickCompanyHint: 'Orta tablodan bir denizcilik şirketine tıklayın. Gerçek logosu ve IMO gemileri burada listelenir.',
    closeBtn: 'KAPAT',
    resetFilters: 'SIFIRLA',
    loadMoreLocal: 'DAHA FAZLA GÖSTER (+150)',
    loadNextPage: 'SUNUCUDAN SONRAKİ SAYFAYI YÜKLE',
    recordsUnit: 'ŞİRKET',
    vesselsUnit: 'GEMİ',
  },
  en: {
    openPickerBtn: 'SELECT OFFICIAL COMPANY & REAL FLEET',
    modalTitle: 'CAELUS · OFFICIAL COMPANY & REAL FLEET DIRECTORY',
    modalSubtitle: 'GLEIF GLOBAL LEI · WIKIDATA ACTIVE IMO FLEETS · FINTRAFFIC LIVE AIS',
    searchPlaceholder: 'Search maritime operator, company name, or LEI (Maersk, MSC, Arkas, DFDS...)',
    searchBtn: 'SEARCH',
    searching: 'SEARCHING...',
    filtersHeading: 'FILTERS',
    countryHeading: 'COUNTRY / FLAG',
    operatorsHeading: 'MAJOR OPERATORS',
    allCountries: 'All',
    colCompany: 'OFFICIAL LEGAL NAME',
    colCountry: 'COUNTRY',
    colPort: 'PORT',
    colFleetOrLei: 'FLEET / LEI',
    companiesHeading: '01 · OFFICIAL MARITIME COMPANIES',
    fleetHeading: '02 · REAL FLEET VESSELS',
    vesselFilterPlaceholder: 'Filter vessel name, 7-digit IMO, or MMSI...',
    allLengths: 'All Lengths',
    allSources: 'All Sources',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'Live AIS',
    refreshBtn: 'REFRESH',
    scanning: 'SCANNING...',
    forge3dBtn: 'FORGE 3D',
    photoChecking: 'Finding photo…',
    photoNone: 'No verified photo',
    photoVerified: 'Verified by IMO',
    noCompanies: 'No matching official GLEIF companies found.',
    noVessels: 'No public IMO fleet records found for this entity.',
    pickCompanyHint: 'Select any shipping company from the center table to inspect its official logo and real IMO fleet.',
    closeBtn: 'CLOSE',
    resetFilters: 'RESET',
    loadMoreLocal: 'SHOW MORE (+150)',
    loadNextPage: 'LOAD NEXT PAGE FROM GLEIF',
    recordsUnit: 'COMPANIES',
    vesselsUnit: 'VESSELS',
  },
  el: {
    openPickerBtn: 'ΕΠΙΛΟΓΗ ΕΤΑΙΡΕΙΑΣ & ΠΡΑΓΜΑΤΙΚΟΥ ΣΤΟΛΟΥ',
    modalTitle: 'CAELUS · ΕΠΙΣΗΜΟΣ ΚΑΤΑΛΟΓΟΣ ΕΤΑΙΡΕΙΩΝ & ΣΤΟΛΟΥ',
    modalSubtitle: 'GLEIF LEI · WIKIDATA IMO · FINTRAFFIC LIVE AIS',
    searchPlaceholder: 'Αναζήτηση εταιρείας ή LEI (Attica, Maersk, MSC, DFDS...)',
    searchBtn: 'ΑΝΑΖΗΤΗΣΗ',
    searching: 'ΑΝΑΖΗΤΗΣΗ...',
    filtersHeading: 'ΦΙΛΤΡΑ',
    countryHeading: 'ΧΩΡΑ',
    operatorsHeading: 'ΕΤΑΙΡΕΙΕΣ',
    allCountries: 'Όλες',
    colCompany: 'ΕΠΩΝΥΜΙΑ ΕΤΑΙΡΕΙΑΣ',
    colCountry: 'ΧΩΡΑ',
    colPort: 'ΛΙΜΑΝΙ',
    colFleetOrLei: 'ΣΤΟΛΟΣ / LEI',
    companiesHeading: '01 · ΕΠΙΣΗΜΕΣ ΝΑΥΤΙΛΙΑΚΕΣ ΕΤΑΙΡΕΙΕΣ',
    fleetHeading: '02 · ΠΡΑΓΜΑΤΙΚΟΣ ΣΤΟΛΟΣ',
    vesselFilterPlaceholder: 'Φίλτρο πλοίου, IMO ή MMSI...',
    allLengths: 'Όλα τα μήκη',
    allSources: 'Όλες οι πηγές',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'Live AIS',
    refreshBtn: 'ΑΝΑΝΕΩΣΗ',
    scanning: 'ΣΑΡΩΣΗ...',
    forge3dBtn: '3D ΜΟΝΤΕΛΟ',
    photoChecking: 'Αναζήτηση φωτογραφίας…',
    photoNone: 'Χωρίς επαληθευμένη φωτογραφία',
    photoVerified: 'Επαληθεύτηκε με IMO',
    noCompanies: 'Δεν βρέθηκαν εταιρείες.',
    noVessels: 'Δεν βρέθηκαν πλοία IMO.',
    pickCompanyHint: 'Επιλέξτε εταιρεία από τον κεντρικό πίνακα για να δείτε τον στόλο της.',
    closeBtn: 'ΚΛΕΙΣΙΜΟ',
    resetFilters: 'ΕΠΑΝΑΦΟΡΑ',
    loadMoreLocal: 'ΠΕΡΙΣΣΟΤΕΡΑ (+150)',
    loadNextPage: 'ΦΟΡΤΩΣΗ ΕΠΟΜΕΝΗΣ ΣΕΛΙΔΑΣ',
    recordsUnit: 'ΕΤΑΙΡΕΙΕΣ',
    vesselsUnit: 'ΠΛΟΙΑ',
  },
  fr: {
    openPickerBtn: 'SÉLECTIONNER ARMATEUR & FLOTTE RÉELLE',
    modalTitle: 'CAELUS · RÉPERTOIRE OFFICIEL ARMATEURS & FLOTTES',
    modalSubtitle: 'GLEIF LEI · WIKIDATA IMO · FINTRAFFIC AIS DIRECT',
    searchPlaceholder: 'Rechercher un armateur ou LEI (CMA CGM, Maersk, MSC, DFDS...)',
    searchBtn: 'CHERCHER',
    searching: 'RECHERCHE...',
    filtersHeading: 'FILTRES',
    countryHeading: 'PAYS',
    operatorsHeading: 'ARMATEURS',
    allCountries: 'Tous',
    colCompany: 'RAISON SOCIALE OFFICIELLE',
    colCountry: 'PAYS',
    colPort: 'PORT',
    colFleetOrLei: 'FLOTTE / LEI',
    companiesHeading: '01 · COMPAGNIES MARITIMES OFFICIELLES',
    fleetHeading: '02 · NAVIRES RÉELS DE LA FLOTTE',
    vesselFilterPlaceholder: 'Filtrer par nom de navire, IMO ou MMSI...',
    allLengths: 'Toutes longueurs',
    allSources: 'Toutes sources',
    sourceWikidata: 'Wikidata IMO',
    sourceAis: 'AIS Direct',
    refreshBtn: 'ACTUALISER',
    scanning: 'SCAN...',
    forge3dBtn: 'FORGER 3D',
    photoChecking: 'Recherche photo…',
    photoNone: 'Aucune photo vérifiée',
    photoVerified: 'Vérifié par IMO',
    noCompanies: 'Aucune compagnie trouvée.',
    noVessels: 'Aucun navire IMO trouvé.',
    pickCompanyHint: 'Cliquez sur une compagnie au centre pour afficher sa flotte réelle ici.',
    closeBtn: 'FERMER',
    resetFilters: 'RÉINITIALISER',
    loadMoreLocal: 'AFFICHER PLUS (+150)',
    loadNextPage: 'CHARGER LA PAGE SUIVANTE',
    recordsUnit: 'COMPAGNIES',
    vesselsUnit: 'NAVIRES',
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
  const { t, tf, locale } = useI18n();
  const pickerLocale: 'tr' | 'en' | 'el' | 'fr' =
    locale.startsWith('en') ? 'en' : locale.startsWith('el') ? 'el' : locale.startsWith('fr') ? 'fr' : 'tr';
  const copy = MODAL_COPY[pickerLocale];

  const [pickerOpen, setPickerOpen] = useState<boolean>(false);
  const [manualOpen, setManualOpen] = useState<boolean>(companies.length === 0);
  const [legalName, setLegalName] = useState<string>('');
  const [shortCode, setShortCode] = useState<string>('');
  const [homePortUnLocode, setHomePortUnLocode] = useState<string>(
    VERIFIED_MARITIME_PORTS[0]?.unlocode ?? ''
  );
  const [brandColorHex, setBrandColorHex] = useState<string>('#1E3A5F');
  const [accentColorHex, setAccentColorHex] = useState<string>('#0369A1');
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [logoSha, setLogoSha] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [gleifQuery, setGleifQuery] = useState<string>('');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [visibleCompaniesCount, setVisibleCompaniesCount] = useState<number>(150);
  const [gleifLoading, setGleifLoading] = useState<boolean>(false);
  const [gleifCompanies, setGleifCompanies] = useState<LiveGleifCompanyItem[]>([]);

  const [fleetLoading, setFleetLoading] = useState<boolean>(false);
  const [liveFleetVessels, setLiveFleetVessels] = useState<LiveFleetVesselItem[]>([]);
  const [vesselQuery, setVesselQuery] = useState<string>('');
  const [minLoaFilter, setMinLoaFilter] = useState<number>(0);
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'WIKIDATA' | 'AIS'>('ALL');

  const fetchLiveCompanies = async (q: string, page = 1, append = false) => {
    if (typeof fetch !== 'function') return;
    setGleifLoading(true);
    try {
      const resp = await fetch(
        `/api/v1/fleet/companies/search?q=${encodeURIComponent(q.trim())}&page=${page}`
      );
      if (resp.ok) {
        const data = (await resp.json()) as { companies?: LiveGleifCompanyItem[] };
        if (Array.isArray(data.companies)) {
          setCurrentPage(page);
          if (append) {
            setGleifCompanies((prev) => {
              const seen = new Set(prev.map((p) => p.lei));
              const merged = [...prev];
              for (const item of data.companies ?? []) {
                if (!seen.has(item.lei)) {
                  seen.add(item.lei);
                  merged.push(item);
                }
              }
              return merged;
            });
            setVisibleCompaniesCount((c) => c + 150);
          } else {
            setGleifCompanies(data.companies);
            setVisibleCompaniesCount(150);
          }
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
      void fetchLiveCompanies(gleifQuery, 1, false);
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPickerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen]);

  useEffect(() => {
    if (activeCompany?.legalName) {
      void fetchLiveFleet(activeCompany.legalName, activeCompany.companyId);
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
      brandColorHex: '#262626',
      accentColorHex: '#FFFFFF',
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
    setLogoSha(sha256HexSync(new Uint8Array(buf)));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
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
    setManualOpen(false);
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
              background: 'rgba(0, 0, 0, 0.88)',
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
                width: 'min(1400px, 95vw)',
                height: 'min(840px, 88vh)',
                background: '#050505',
                border: '1px solid #FFFFFF',
                borderRadius: '0px',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                color: '#FFFFFF',
              }}
            >
              {/* Pure CAELUS v6 Monochrome Header */}
              <div
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid #262626',
                  background: '#050505',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Globe size={14} color="#FFFFFF" />
                    <span className="caelus-telemetry-num" style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '0.14em', color: '#FFFFFF' }}>
                      {copy.modalTitle}
                    </span>
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '10px', color: '#737373', letterSpacing: '0.12em', marginTop: '4px' }}>
                    {copy.modalSubtitle}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    fontSize: '11px',
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    borderRadius: '0px',
                    border: '1px solid #FFFFFF',
                    background: '#050505',
                    color: '#FFFFFF',
                    cursor: 'pointer',
                  }}
                >
                  <X size={13} />
                  <span>{copy.closeBtn}</span>
                </button>
              </div>

              {/* Crisp Monochrome Search Bar */}
              <div
                style={{
                  padding: '12px 20px',
                  borderBottom: '1px solid #262626',
                  background: '#050505',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <Search size={14} color="#A3A3A3" />
                <input
                  type="text"
                  autoFocus
                  data-testid="fleet-gleif-search-input"
                  value={gleifQuery}
                  onChange={(e) => setGleifQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void fetchLiveCompanies(gleifQuery, 1, false);
                    }
                  }}
                  placeholder={copy.searchPlaceholder}
                  style={{
                    flex: 1,
                    fontSize: '13px',
                    height: '36px',
                    padding: '0 12px',
                    borderRadius: '0px',
                    border: '1px solid #333333',
                    background: '#050505',
                    color: '#FFFFFF',
                    outline: 'none',
                  }}
                />
                <button
                  type="button"
                  data-testid="fleet-gleif-search-btn"
                  disabled={gleifLoading}
                  onClick={() => void fetchLiveCompanies(gleifQuery, 1, false)}
                  style={{
                    padding: '0 18px',
                    height: '36px',
                    fontSize: '11px',
                    fontWeight: 800,
                    letterSpacing: '0.12em',
                    borderRadius: '0px',
                    border: '1px solid #FFFFFF',
                    background: '#FFFFFF',
                    color: '#0A0A0A',
                    cursor: 'pointer',
                  }}
                >
                  {gleifLoading ? copy.searching : copy.searchBtn}
                </button>
                {(gleifQuery || countryFilter !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setGleifQuery('');
                      setCountryFilter('ALL');
                      void fetchLiveCompanies('', 1, false);
                    }}
                    style={{
                      padding: '0 14px',
                      height: '36px',
                      fontSize: '11px',
                      fontWeight: 700,
                      letterSpacing: '0.1em',
                      borderRadius: '0px',
                      border: '1px solid #404040',
                      background: '#050505',
                      color: '#D4D4D4',
                      cursor: 'pointer',
                    }}
                  >
                    {copy.resetFilters}
                  </button>
                )}
              </div>

              {/* 3-Column v6 Architectural Grid */}
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: 'grid',
                  gridTemplateColumns: '210px minmax(0, 1.2fr) minmax(380px, 1fr)',
                }}
              >
                {/* COL 1: Facet Filter Sidebar */}
                <aside
                  style={{
                    borderRight: '1px solid #262626',
                    background: '#050505',
                    padding: '14px',
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '16px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Filter size={11} color="#FFFFFF" />
                    <span className="caelus-telemetry-num" style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.14em', color: '#FFFFFF' }}>
                      {copy.filtersHeading}
                    </span>
                  </div>

                  {/* Country Filter */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span className="caelus-telemetry-num" style={{ fontSize: '9.5px', fontWeight: 700, color: '#737373', letterSpacing: '0.12em' }}>
                      {copy.countryHeading}
                    </span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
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
                              background: active ? '#FFFFFF' : 'transparent',
                              color: active ? '#0A0A0A' : '#A3A3A3',
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <span>{code === 'ALL' ? copy.allCountries : code}</span>
                            <span className="caelus-telemetry-num" style={{ fontSize: '10px', color: active ? '#0A0A0A' : '#525252' }}>
                              {String(count)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quick Operators */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', borderTop: '1px solid #262626', paddingTop: '12px' }}>
                    <span className="caelus-telemetry-num" style={{ fontSize: '9.5px', fontWeight: 700, color: '#737373', letterSpacing: '0.12em' }}>
                      {copy.operatorsHeading}
                    </span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                      {QUICK_OPERATORS.map((op) => {
                        const active = gleifQuery.toLowerCase() === op.toLowerCase();
                        return (
                          <button
                            key={op}
                            type="button"
                            onClick={() => {
                              setGleifQuery(op);
                              setCountryFilter('ALL');
                              void fetchLiveCompanies(op, 1, false);
                            }}
                            style={{
                              padding: '5px 8px',
                              fontSize: '11px',
                              fontWeight: active ? 700 : 500,
                              border: 'none',
                              background: active ? '#FFFFFF' : 'transparent',
                              color: active ? '#0A0A0A' : '#D4D4D4',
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

                {/* COL 2: Wide Official Maritime Companies Table */}
                <div
                  data-testid="fleet-gleif-company-picker"
                  style={{
                    borderRight: '1px solid #262626',
                    display: 'flex',
                    flexDirection: 'column',
                    minHeight: 0,
                    background: '#050505',
                  }}
                >
                  <div
                    style={{
                      padding: '10px 16px',
                      borderBottom: '1px solid #262626',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span className="caelus-telemetry-num" style={{ fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.12em', color: '#FFFFFF' }}>
                      {copy.companiesHeading}
                    </span>
                    <span className="caelus-telemetry-num" style={{ fontSize: '11px', fontWeight: 700, color: '#FFFFFF' }}>
                      {`${filteredCompanies.length} ${copy.recordsUnit}`}
                    </span>
                  </div>

                  {/* Table Header */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) 52px 66px 110px',
                      gap: '8px',
                      padding: '8px 16px',
                      borderBottom: '1px solid #262626',
                      background: '#0A0A0A',
                      fontSize: '9.5px',
                      fontWeight: 700,
                      color: '#737373',
                      letterSpacing: '0.12em',
                    }}
                  >
                    <span>{copy.colCompany}</span>
                    <span>{copy.colCountry}</span>
                    <span>{copy.colPort}</span>
                    <span>{copy.colFleetOrLei}</span>
                  </div>

                  {/* Table Rows */}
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
                                gridTemplateColumns: 'minmax(0, 1fr) 52px 66px 110px',
                                gap: '8px',
                                alignItems: 'center',
                                padding: '10px 16px',
                                border: 'none',
                                borderBottom: '1px solid #171717',
                                background: isSelected ? '#FFFFFF' : '#050505',
                                color: isSelected ? '#0A0A0A' : '#FFFFFF',
                                cursor: 'pointer',
                                textAlign: 'left',
                                fontSize: '12px',
                              }}
                            >
                              <span style={{ fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {item.legalName}
                              </span>
                              <span className="caelus-telemetry-num" style={{ fontSize: '11px', color: isSelected ? '#0A0A0A' : '#A3A3A3' }}>
                                {item.country}
                              </span>
                              <span className="caelus-telemetry-num" style={{ fontSize: '11px', color: isSelected ? '#0A0A0A' : '#D4D4D4' }}>
                                {item.homePortUnLocode}
                              </span>
                              <span
                                className="caelus-telemetry-num"
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: item.fleetCount ? 700 : 400,
                                  color: isSelected ? '#0A0A0A' : item.fleetCount ? '#10B981' : '#737373',
                                }}
                              >
                                {item.fleetCount ? `${item.fleetCount} ${copy.vesselsUnit}` : `${item.lei.slice(0, 10)}…`}
                              </span>
                            </button>
                          );
                        })}

                        <div
                          style={{
                            padding: '12px 16px',
                            display: 'flex',
                            flexWrap: 'wrap',
                            justifyContent: 'center',
                            gap: '8px',
                            background: '#050505',
                            borderTop: '1px solid #262626',
                          }}
                        >
                          {filteredCompanies.length > visibleCompaniesCount && (
                            <button
                              type="button"
                              onClick={() => setVisibleCompaniesCount((c) => c + 150)}
                              style={{
                                padding: '7px 14px',
                                fontSize: '11px',
                                fontWeight: 700,
                                letterSpacing: '0.08em',
                                borderRadius: '0px',
                                border: '1px solid #FFFFFF',
                                background: '#050505',
                                color: '#FFFFFF',
                                cursor: 'pointer',
                              }}
                            >
                              {`${copy.loadMoreLocal} (${filteredCompanies.length - visibleCompaniesCount})`}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={gleifLoading}
                            onClick={() => void fetchLiveCompanies(gleifQuery, currentPage + 1, true)}
                            style={{
                              padding: '7px 14px',
                              fontSize: '11px',
                              fontWeight: 700,
                              letterSpacing: '0.08em',
                              borderRadius: '0px',
                              border: '1px solid #404040',
                              background: '#111111',
                              color: '#FFFFFF',
                              cursor: 'pointer',
                            }}
                          >
                            {gleifLoading ? copy.searching : `${copy.loadNextPage} (#${currentPage + 1})`}
                          </button>
                        </div>
                      </>
                    ) : (
                      !gleifLoading && (
                        <div style={{ padding: '24px 16px', fontSize: '12px', color: '#737373' }}>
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
                    background: '#050505',
                  }}
                >
                  <div
                    style={{
                      padding: '10px 16px',
                      borderBottom: '1px solid #262626',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      <Ship size={13} color="#FFFFFF" />
                      <span className="caelus-telemetry-num" style={{ fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.12em', color: '#FFFFFF' }}>
                        {copy.fleetHeading}
                      </span>
                    </div>
                    {activeCompany && (
                      <button
                        type="button"
                        disabled={fleetLoading}
                        onClick={() => void fetchLiveFleet(activeCompany.legalName, activeCompany.companyId)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '4px 9px',
                          fontSize: '10px',
                          fontWeight: 700,
                          letterSpacing: '0.08em',
                          borderRadius: '0px',
                          border: '1px solid #404040',
                          background: '#050505',
                          color: '#FFFFFF',
                          cursor: 'pointer',
                        }}
                      >
                        <RefreshCw size={10} />
                        <span>{fleetLoading ? copy.scanning : copy.refreshBtn}</span>
                      </button>
                    )}
                  </div>

                  {!activeCompany ? (
                    <div style={{ padding: '28px 18px', fontSize: '12.5px', color: '#A3A3A3', lineHeight: 1.6 }}>
                      {copy.pickCompanyHint}
                    </div>
                  ) : (
                    <>
                      {/* Selected Company Header + Fleet Filters */}
                      <div
                        style={{
                          padding: '12px 16px',
                          borderBottom: '1px solid #262626',
                          background: '#050505',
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
                                  width: '28px',
                                  height: '28px',
                                  objectFit: 'contain',
                                  background: '#FFFFFF',
                                  padding: '2px',
                                  border: '1px solid #262626',
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {activeCompany.legalName}
                            </span>
                          </div>
                          <span className="caelus-telemetry-num" style={{ fontSize: '10.5px', fontWeight: 700, color: '#10B981', flexShrink: 0 }}>
                            {`${filteredVessels.length} ${copy.vesselsUnit}`}
                          </span>
                        </div>

                        <input
                          type="text"
                          value={vesselQuery}
                          onChange={(e) => setVesselQuery(e.target.value)}
                          placeholder={copy.vesselFilterPlaceholder}
                          style={{
                            fontSize: '11.5px',
                            height: '30px',
                            padding: '0 10px',
                            borderRadius: '0px',
                            border: '1px solid #333333',
                            background: '#050505',
                            color: '#FFFFFF',
                            outline: 'none',
                          }}
                        />

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                          <select
                            aria-label={copy.allLengths}
                            className="caelus-telemetry-num"
                            value={String(minLoaFilter)}
                            onChange={(e) => setMinLoaFilter(Number(e.target.value))}
                            style={{
                              fontSize: '11px',
                              height: '28px',
                              padding: '0 6px',
                              borderRadius: '0px',
                              border: '1px solid #333333',
                              background: '#050505',
                              color: '#FFFFFF',
                            }}
                          >
                            <option value="0">{copy.allLengths}</option>
                            <option value="50">{'50m+'}</option>
                            <option value="120">{'120m+'}</option>
                            <option value="200">{'200m+'}</option>
                          </select>

                          <select
                            aria-label={copy.allSources}
                            value={sourceFilter}
                            onChange={(e) => setSourceFilter(e.target.value as 'ALL' | 'WIKIDATA' | 'AIS')}
                            style={{
                              fontSize: '11px',
                              height: '28px',
                              padding: '0 6px',
                              borderRadius: '0px',
                              border: '1px solid #333333',
                              background: '#050505',
                              color: '#FFFFFF',
                            }}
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
                          filteredVessels.slice(0, 60).map((v) => (
                            <div
                              key={v.imo}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                padding: '10px 16px',
                                borderBottom: '1px solid #171717',
                                background: '#050505',
                              }}
                            >
                              <VesselPhotoThumb
                                imo={v.imo}
                                name={v.name}
                                labels={{ checking: copy.photoChecking, none: copy.photoNone, verified: copy.photoVerified }}
                              />
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {v.name}
                                </div>
                                <div className="caelus-telemetry-num" style={{ fontSize: '10.5px', color: '#A3A3A3', marginTop: '2px' }}>
                                  {`IMO ${v.imo}${v.mmsi ? ` · MMSI ${v.mmsi}` : ''}${v.loaMeters ? ` · ${v.loaMeters}m` : ''}`}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectLiveVesselImo?.(v.imo, v.name);
                                  setPickerOpen(false);
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '6px 12px',
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  letterSpacing: '0.08em',
                                  borderRadius: '0px',
                                  border: '1px solid #FFFFFF',
                                  background: '#FFFFFF',
                                  color: '#0A0A0A',
                                  cursor: 'pointer',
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
                            <div style={{ padding: '20px 16px', fontSize: '12px', color: '#737373' }}>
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
          background: '#050505',
          border: '1px solid #262626',
          borderRadius: '0px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Building2 size={14} color="#FFFFFF" />
          <span className="caelus-label-xs">{tf('fleet-company-heading')}</span>
        </div>

        {/* Compact Active Company Bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            data-testid="fleet-company-brand-swatch"
            aria-hidden="true"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '0px',
              border: '1px solid #333333',
              background: activeCompany?.logoDataUrl ? '#FFFFFF' : '#0A0A0A',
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
                style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '2px' }}
              />
            ) : null}
          </span>

          <select
            aria-label={tf('fleet-company-select-aria')}
            data-testid="fleet-company-select"
            className="caelus-input"
            value={activeCompany?.companyId ?? ''}
            onChange={(e) => onSelectCompany(e.target.value)}
            style={{
              flex: 1,
              fontSize: '12px',
              fontWeight: 600,
              height: '30px',
              padding: '0 8px',
              borderRadius: '0px',
              background: '#050505',
              border: '1px solid #333333',
              color: '#FFFFFF',
            }}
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
                border: '1px solid #333333',
                background: '#0A0A0A',
                flexShrink: 0,
              }}
            >
              {activeCompany.homePortUnLocode}
            </span>
          )}
        </div>

        {/* Single Official Directory Picker Button (Zero Manual Entry) */}
        <button
          type="button"
          data-testid="fleet-open-picker-modal-btn"
          onClick={() => setPickerOpen(true)}
          style={{
            width: '100%',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            padding: '10px 12px',
            fontSize: '11px',
            fontWeight: 800,
            letterSpacing: '0.1em',
            borderRadius: '0px',
            border: '1px solid #FFFFFF',
            background: '#FFFFFF',
            color: '#0A0A0A',
            cursor: 'pointer',
          }}
        >
          <Globe size={13} />
          <span>{copy.openPickerBtn}</span>
        </button>
        <button
          type="button"
          data-testid="fleet-company-new-btn"
          aria-expanded={manualOpen}
          onClick={() => setManualOpen((v) => !v)}
          className="caelus-btn-ghost"
          style={{ width: '100%', padding: '8px 12px', fontSize: '11px', borderRadius: '0px' }}
        >
          {tf('fleet-company-new-btn')}
        </button>

        {/* Optional Manual Company Creator (only shown when "+ Yeni Şirket" clicked) */}
        {manualOpen && (
          <form
            onSubmit={handleManualSubmit}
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

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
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
                    flexShrink: 0,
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
                  style={{ flex: 1, minWidth: 0, fontSize: '11.5px', height: '30px', borderRadius: '0px' }}
                />
              </div>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
              <span className="caelus-label-xs">{tf('fleet-company-accent-color')}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <input
                  type="color"
                  aria-label={tf('fleet-company-accent-color')}
                  value={accentColorHex}
                  onChange={(e) => setAccentColorHex(e.target.value.toUpperCase())}
                  style={{
                    width: '32px',
                    flexShrink: 0,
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
                  style={{ flex: 1, minWidth: 0, fontSize: '11.5px', height: '30px', borderRadius: '0px' }}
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
