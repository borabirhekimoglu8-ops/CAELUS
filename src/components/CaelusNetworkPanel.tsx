import React, { useCallback, useEffect, useState } from 'react';
import { Radio, RefreshCw, ShieldCheck, ShieldAlert, Copy, Check } from 'lucide-react';
import { useI18n, type CaelusLocale } from '../i18n';
import { buildDesktopStationCommands } from '../network/stationDesktopBridge';

interface PublicStationSummary {
  station_id: string;
  label: string;
  station_kind: 'shore' | 'ship' | 'desktop';
  lat: number | null;
  lon: number | null;
  precision_deg: number;
  messages_per_hour: number;
  unique_vessels_24h: number;
  range_nm: number;
  uptime_7d_pct: number;
  total_messages: number;
  pro_unlocked: boolean;
  last_seen_utc: string | null;
}

interface NetworkCoverageResponse {
  ok: boolean;
  db_bound: boolean;
  active_stations: number;
  quarantined_stations: number;
  live_vessels: number;
  messages_last_hour: number;
  stations: PublicStationSummary[];
  free_tier_capacity: {
    d1_daily_write_limit: number;
    worker_daily_request_limit: number;
    estimated_max_raw_messages_per_day_free_plan: number;
    aggregation_window_s: number;
  };
  contributor_programme: {
    min_avg_vessels_per_day: number;
    min_uptime_7d_pct: number;
  };
  fetched_at_utc: string;
}

interface MyStationEntry {
  station_id: string;
  label: string;
  station_kind: 'shore' | 'ship' | 'desktop';
  status: 'active' | 'quarantined';
  quarantine_reason: string | null;
  public_lat: number | null;
  public_lon: number | null;
  location_opt_in: boolean;
  linked_to_company: boolean;
  total_messages: number;
  total_dropped: number;
  range_nm: number;
  avg_vessels_per_day_7d: number;
  uptime_7d_pct: number;
  active_hours_7d: number;
  pro_unlocked: boolean;
  created_utc: string;
  last_seen_utc: string | null;
}

interface MyStationsResponse {
  ok: boolean;
  signed_in: boolean;
  company_pro_unlocked: boolean;
  thresholds: {
    min_avg_vessels_per_day: number;
    min_uptime_7d_pct: number;
  };
  stations: MyStationEntry[];
  fetched_at_utc: string;
}

interface NetworkCopy {
  sectionTitle: string;
  sectionSubtitle: string;
  tabCoverage: string;
  tabMyStation: string;
  refreshBtn: string;
  kpiActiveStations: string;
  kpiLiveVessels: string;
  kpiMsgHour: string;
  kpiQuarantined: string;
  colStation: string;
  colKind: string;
  colCoords: string;
  colMsgHour: string;
  colVessels24h: string;
  colRangeNm: string;
  colUptime7d: string;
  colPro: string;
  emptyStations: string;
  privacyNote: string;
  proRuleSummary: string;
  proUnlockedBadge: string;
  proInProgressBadge: string;
  statusActive: string;
  statusQuarantined: string;
  lookupPlaceholder: string;
  lookupBtn: string;
  setupHeading: string;
  setupSub: string;
  copyCmdBtn: string;
  copiedBtn: string;
  kindShore: string;
  kindShip: string;
  kindDesktop: string;
  avgVesselsLabel: string;
  uptimeLabel: string;
  capacityLabel: string;
  unknownCoord: string;
}

const NETWORK_COPY: Record<CaelusLocale, NetworkCopy> = {
  tr: {
    sectionTitle: 'CAELUS Ağı — Küresel Gönüllü & Gemi AIS Alıcı Ağı',
    sectionSubtitle: 'Kıyı gönüllüleri ve Starlink bağlı müşteri gemilerinden Ed25519 imzalı, gümrüksüz/anahtarsız canlı AIS kapsama ağı.',
    tabCoverage: 'Genel Kapsama Haritası',
    tabMyStation: 'İstasyonum & Katkı Programı',
    refreshBtn: 'Ağı Yenile',
    kpiActiveStations: 'Aktif İstasyon',
    kpiLiveVessels: 'Ağ Canlı Gemi',
    kpiMsgHour: 'Mesaj / Saat',
    kpiQuarantined: 'Karantina',
    colStation: 'İSTASYON',
    colKind: 'TÜR',
    colCoords: 'KONUM (0.1°)',
    colMsgHour: 'MESAJ/SA',
    colVessels24h: '24S GEMİ',
    colRangeNm: 'MENZİL (NM)',
    colUptime7d: '7G ÇALIŞMA',
    colPro: 'CAELUS PRO',
    emptyStations: 'Henüz bağlı aktif alıcı istasyonu yok. İlk istasyonu kurmak için İstasyonum sekmesindeki komutu çalıştırın.',
    privacyNote: 'Gizlilik: Açık haritada istasyon konumları açık onay olmadıkça 0.1° hassasiyete yuvarlanır; operatör kimliği yayımlanmaz.',
    proRuleSummary: 'Katkı Programı: 7 gün ortalamasında günde en az 10 tekil gemi ve %90 çalışma süresi sağlayan istasyon bağlı hesapta CAELUS Pro açar.',
    proUnlockedBadge: 'CAELUS PRO AÇIK',
    proInProgressBadge: 'GELİŞİMDE',
    statusActive: 'AKTİF',
    statusQuarantined: 'KARANTİNA',
    lookupPlaceholder: 'İstasyon kimliği sorgula (stn_...)',
    lookupBtn: 'Sorgula',
    setupHeading: 'Hızlı İstasyon Kurulumu (Dış AIS-catcher UDP -> caelus-station)',
    setupSub: 'Gemilerde yalnızca mürettebat/Starlink internetine bağlayın; köprüüstü seyir veya OT ağına asla bağlamayın (IACS UR E26/E27).',
    copyCmdBtn: 'Komutu Kopyala',
    copiedBtn: 'Kopyalandı',
    kindShore: 'KIYI',
    kindShip: 'GEMİ',
    kindDesktop: 'MASAÜSTÜ',
    avgVesselsLabel: '7G Ort. Gemi/Gün',
    uptimeLabel: '7G Çalışma Süresi',
    capacityLabel: 'Ücretsiz Plan Kapasite (1 dk toplulaştırma)',
    unknownCoord: 'bilinmiyor',
  },
  en: {
    sectionTitle: 'CAELUS Network — Global Shore & Ship AIS Receiver Network',
    sectionSubtitle: 'Ed25519-signed, passwordless live AIS coverage from shore volunteers and Starlink-connected customer ships.',
    tabCoverage: 'Public Coverage',
    tabMyStation: 'My Station & Contributor Pro',
    refreshBtn: 'Refresh Network',
    kpiActiveStations: 'Active Stations',
    kpiLiveVessels: 'Network Vessels',
    kpiMsgHour: 'Messages / Hour',
    kpiQuarantined: 'Quarantined',
    colStation: 'STATION',
    colKind: 'TYPE',
    colCoords: 'POS (0.1°)',
    colMsgHour: 'MSG/H',
    colVessels24h: '24H SHIPS',
    colRangeNm: 'RANGE (NM)',
    colUptime7d: '7D UPTIME',
    colPro: 'CAELUS PRO',
    emptyStations: 'No active receiver stations reporting yet. Use the My Station tab to register your first shore or ship receiver.',
    privacyNote: 'Privacy: public station coordinates are rounded to 0.1° unless explicitly opted in; operator identity is never published.',
    proRuleSummary: 'Contributor Programme: stations averaging >= 10 unique vessels/day and >= 90% uptime over 7 days unlock CAELUS Pro for the linked account.',
    proUnlockedBadge: 'CAELUS PRO ACTIVE',
    proInProgressBadge: 'IN PROGRESS',
    statusActive: 'ACTIVE',
    statusQuarantined: 'QUARANTINED',
    lookupPlaceholder: 'Lookup station ID (stn_...)',
    lookupBtn: 'Lookup',
    setupHeading: 'Quick Station Setup (External AIS-catcher UDP -> caelus-station)',
    setupSub: 'On ships, connect ONLY to crew/Starlink internet — never to bridge navigation or OT networks (IACS UR E26/E27).',
    copyCmdBtn: 'Copy Command',
    copiedBtn: 'Copied',
    kindShore: 'SHORE',
    kindShip: 'SHIP',
    kindDesktop: 'DESKTOP',
    avgVesselsLabel: '7d Avg Ships/Day',
    uptimeLabel: '7d Uptime',
    capacityLabel: 'Free-Plan Capacity (60s aggregation)',
    unknownCoord: 'unknown',
  },
  el: {
    sectionTitle: 'Δίκτυο CAELUS — Παγκόσμιο Δίκτυο Δεκτών AIS Ακτής & Πλοίων',
    sectionSubtitle: 'Ζωντανή κάλυψη AIS με υπογραφή Ed25519 από εθελοντές ακτής και πλοία με Starlink.',
    tabCoverage: 'Δημόσια Κάλυψη',
    tabMyStation: 'Ο Σταθμός μου & CAELUS Pro',
    refreshBtn: 'Ανανέωση Δικτύου',
    kpiActiveStations: 'Ενεργοί Σταθμοί',
    kpiLiveVessels: 'Πλοία Δικτύου',
    kpiMsgHour: 'Μηνύματα / Ώρα',
    kpiQuarantined: 'Καραντίνα',
    colStation: 'ΣΤΑΘΜΟΣ',
    colKind: 'ΤΥΠΟΣ',
    colCoords: 'ΘΕΣΗ (0.1°)',
    colMsgHour: 'ΜΗΝ/Ω',
    colVessels24h: '24Ω ΠΛΟΙΑ',
    colRangeNm: 'ΕΜΒΕΛΕΙΑ (NM)',
    colUptime7d: '7Η ΛΕΙΤΟΥΡΓΙΑ',
    colPro: 'CAELUS PRO',
    emptyStations: 'Δεν υπάρχουν ακόμη ενεργοί σταθμοί. Χρησιμοποιήστε την καρτέλα Ο Σταθμός μου για εγκατάσταση.',
    privacyNote: 'Απόρρητο: οι συντεταγμένες στρογγυλοποιούνται σε 0.1° χωρίς ρητή συναίνεση· δεν δημοσιεύεται ταυτότητα χειριστή.',
    proRuleSummary: 'Πρόγραμμα Συνεισφοράς: >= 10 μοναδικά πλοία/ημέρα και >= 90% διαθεσιμότητα 7 ημερών ξεκλειδώνουν το CAELUS Pro.',
    proUnlockedBadge: 'CAELUS PRO ΕΝΕΡΓΟ',
    proInProgressBadge: 'ΣΕ ΕΞΕΛΙΞΗ',
    statusActive: 'ΕΝΕΡΓΟΣ',
    statusQuarantined: 'ΚΑΡΑΝΤΙΝΑ',
    lookupPlaceholder: 'Αναζήτηση ID σταθμού (stn_...)',
    lookupBtn: 'Αναζήτηση',
    setupHeading: 'Γρήγορη Ρύθμιση Σταθμού (Εξωτερικό AIS-catcher UDP -> caelus-station)',
    setupSub: 'Σε πλοία, σύνδεση ΜΟΝΟ σε internet πληρώματος/Starlink — ποτέ σε συστήματα γέφυρας ή OT (IACS UR E26/E27).',
    copyCmdBtn: 'Αντιγραφή Εντολής',
    copiedBtn: 'Αντιγράφηκε',
    kindShore: 'ΑΚΤΗ',
    kindShip: 'ΠΛΟΙΟ',
    kindDesktop: 'ΥΠΟΛΟΓΙΣΤΗΣ',
    avgVesselsLabel: 'Μ.Ο. Πλοία/Ημέρα (7η)',
    uptimeLabel: 'Διαθεσιμότητα 7η',
    capacityLabel: 'Χωρητικότητα Δωρεάν Πλάνου (60δ)',
    unknownCoord: 'άγνωστο',
  },
  fr: {
    sectionTitle: 'Réseau CAELUS — Réseau Mondial de Récepteurs AIS Côtiers & Navires',
    sectionSubtitle: 'Couverture AIS en direct signée Ed25519 depuis les stations côtières bénévoles et navires équipés Starlink.',
    tabCoverage: 'Couverture Publique',
    tabMyStation: 'Ma Station & Programme Pro',
    refreshBtn: 'Actualiser le Réseau',
    kpiActiveStations: 'Stations Actives',
    kpiLiveVessels: 'Navires Réseau',
    kpiMsgHour: 'Messages / Heure',
    kpiQuarantined: 'Quarantaine',
    colStation: 'STATION',
    colKind: 'TYPE',
    colCoords: 'POS (0.1°)',
    colMsgHour: 'MSG/H',
    colVessels24h: 'NAVIRES 24H',
    colRangeNm: 'PORTÉE (NM)',
    colUptime7d: 'DISPO 7J',
    colPro: 'CAELUS PRO',
    emptyStations: 'Aucune station active enregistrée. Utilisez Ma Station pour démarrer votre premier récepteur.',
    privacyNote: 'Confidentialité : positions arrondies à 0.1° sans consentement explicite ; aucune identité opérateur publiée.',
    proRuleSummary: 'Programme Contributeur : >= 10 navires uniques/jour en moyenne et >= 90 % de disponibilité sur 7 jours débloquent CAELUS Pro.',
    proUnlockedBadge: 'CAELUS PRO ACTIF',
    proInProgressBadge: 'EN COURS',
    statusActive: 'ACTIF',
    statusQuarantined: 'QUARANTAINE',
    lookupPlaceholder: 'Rechercher ID station (stn_...)',
    lookupBtn: 'Rechercher',
    setupHeading: 'Installation Rapide (AIS-catcher externe UDP -> caelus-station)',
    setupSub: 'À bord, connectez UNIQUEMENT au réseau équipage/Starlink — jamais à la passerelle ni au réseau OT (IACS UR E26/E27).',
    copyCmdBtn: 'Copier la Commande',
    copiedBtn: 'Copié',
    kindShore: 'CÔTE',
    kindShip: 'NAVIRE',
    kindDesktop: 'BUREAU',
    avgVesselsLabel: 'Moy. Navires/Jour (7j)',
    uptimeLabel: 'Disponibilité 7j',
    capacityLabel: 'Capacité Plan Gratuit (agrégation 60s)',
    unknownCoord: 'inconnu',
  },
};

export const CaelusNetworkPanel: React.FC = () => {
  const { locale } = useI18n();
  const copy = NETWORK_COPY[locale] ?? NETWORK_COPY.en;

  const [subTab, setSubTab] = useState<'coverage' | 'mystation'>('coverage');
  const [coverage, setCoverage] = useState<NetworkCoverageResponse | null>(null);
  const [myStations, setMyStations] = useState<MyStationsResponse | null>(null);
  const [lookupId, setLookupId] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadNetwork = useCallback(async (stationQuery?: string) => {
    setLoading(true);
    try {
      const qs = stationQuery && /^stn_[0-9a-f]{24}$/.test(stationQuery.trim())
        ? `?station_id=${encodeURIComponent(stationQuery.trim())}`
        : '';
      const [covRes, myRes] = await Promise.all([
        fetch('/api/v1/network/coverage').then((r) => (r.ok ? (r.json() as Promise<NetworkCoverageResponse>) : null)).catch(() => null),
        fetch(`/api/v1/network/my-stations${qs}`).then((r) => (r.ok ? (r.json() as Promise<MyStationsResponse>) : null)).catch(() => null),
      ]);
      if (covRes?.ok) setCoverage(covRes);
      if (myRes?.ok) setMyStations(myRes);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNetwork();
  }, [loadNetwork]);

  const cmdPlan = buildDesktopStationCommands();
  const cliSnippet = `AIS-catcher ${cmdPlan.aisCatcherArgs.join(' ')} &\ncaelus-station register --endpoint https://app.caelusmaritime.dev --kind shore --lat 38.3 --lon 26.3\ncaelus-station ${cmdPlan.stationForwarderArgs.join(' ')}`;

  const kindLabel = (k: 'shore' | 'ship' | 'desktop'): string =>
    k === 'ship' ? copy.kindShip : k === 'desktop' ? copy.kindDesktop : copy.kindShore;

  const handleCopyCommand = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(cliSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div
      data-testid="caelus-network-panel"
      className="caelus-frosted-panel"
      style={{
        borderRadius: '0px',
        padding: '18px',
        border: '1px solid var(--caelus-border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Radio size={16} color="var(--caelus-accent-cyan)" />
            <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
              {copy.sectionTitle}
            </span>
          </div>
          <span style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>
            {copy.sectionSubtitle}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            data-testid="caelus-network-tab-coverage"
            onClick={() => setSubTab('coverage')}
            style={{
              borderRadius: '0px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              border: '1px solid var(--caelus-border-subtle)',
              background: subTab === 'coverage' ? 'var(--caelus-ink-primary)' : 'transparent',
              color: subTab === 'coverage' ? 'var(--caelus-surface-primary, #000000)' : 'var(--caelus-ink-primary)',
            }}
          >
            {copy.tabCoverage}
          </button>
          <button
            type="button"
            data-testid="caelus-network-tab-mystation"
            onClick={() => setSubTab('mystation')}
            style={{
              borderRadius: '0px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              border: '1px solid var(--caelus-border-subtle)',
              background: subTab === 'mystation' ? 'var(--caelus-ink-primary)' : 'transparent',
              color: subTab === 'mystation' ? 'var(--caelus-surface-primary, #000000)' : 'var(--caelus-ink-primary)',
            }}
          >
            {copy.tabMyStation}
          </button>
          <button
            type="button"
            onClick={() => void loadNetwork(lookupId)}
            disabled={loading}
            aria-label={copy.refreshBtn}
            style={{
              borderRadius: '0px',
              padding: '6px 10px',
              fontSize: '12px',
              cursor: 'pointer',
              border: '1px solid var(--caelus-border-subtle)',
              background: 'transparent',
              color: 'var(--caelus-ink-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <RefreshCw size={13} />
            <span>{copy.refreshBtn}</span>
          </button>
        </div>
      </div>

      {/* Live Network KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(140px, 1fr))',
          gap: '10px',
        }}
      >
        {[
          { label: copy.kpiActiveStations, value: String(coverage?.active_stations ?? 0) },
          { label: copy.kpiLiveVessels, value: String(coverage?.live_vessels ?? 0) },
          { label: copy.kpiMsgHour, value: String(coverage?.messages_last_hour ?? 0) },
          { label: copy.kpiQuarantined, value: String(coverage?.quarantined_stations ?? 0) },
        ].map((item, idx) => (
          <div
            key={idx}
            style={{
              borderRadius: '0px',
              border: '1px solid var(--caelus-border-subtle)',
              padding: '10px 12px',
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)', textTransform: 'uppercase' }}>
              {item.label}
            </div>
            <div className="caelus-telemetry-num" style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px' }}>
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {subTab === 'coverage' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {!coverage || coverage.stations.length === 0 ? (
            <div
              data-testid="caelus-network-empty"
              style={{
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '14px',
                fontSize: '13px',
                color: 'var(--caelus-ink-muted)',
              }}
            >
              {copy.emptyStations}
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--caelus-border-subtle)', textAlign: 'left' }}>
                    <th style={{ padding: '8px 6px' }}>{copy.colStation}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colKind}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colCoords}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colMsgHour}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colVessels24h}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colRangeNm}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colUptime7d}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colPro}</th>
                  </tr>
                </thead>
                <tbody>
                  {coverage.stations.map((st) => (
                    <tr key={st.station_id} style={{ borderBottom: '1px solid var(--caelus-border-subtle)' }}>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px', fontWeight: 600 }}>
                        {st.label}
                      </td>
                      <td style={{ padding: '8px 6px' }}>{kindLabel(st.station_kind)}</td>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                        {st.lat !== null && st.lon !== null
                          ? `${st.lat.toFixed(1)}, ${st.lon.toFixed(1)}`
                          : copy.unknownCoord}
                      </td>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                        {st.messages_per_hour}
                      </td>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                        {st.unique_vessels_24h}
                      </td>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                        {st.range_nm.toFixed(1)}
                      </td>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                        {`${st.uptime_7d_pct.toFixed(1)}%`}
                      </td>
                      <td style={{ padding: '8px 6px', fontWeight: 600 }}>
                        {st.pro_unlocked ? copy.proUnlockedBadge : copy.proInProgressBadge}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
              fontSize: '11px',
              color: 'var(--caelus-ink-muted)',
            }}
          >
            <span>{copy.privacyNote}</span>
            <span className="caelus-telemetry-num">
              {`${copy.capacityLabel}: ${(coverage?.free_tier_capacity.estimated_max_raw_messages_per_day_free_plan ?? 1_800_000).toLocaleString()} / 24h`}
            </span>
          </div>
        </div>
      ) : (
        <div data-testid="caelus-my-station-view" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ fontSize: '12px', color: 'var(--caelus-ink-primary)' }}>
            {copy.proRuleSummary}
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              type="text"
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value)}
              placeholder={copy.lookupPlaceholder}
              aria-label={copy.lookupPlaceholder}
              style={{
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '7px 10px',
                fontSize: '12px',
                minWidth: '240px',
                background: 'transparent',
                color: 'var(--caelus-ink-primary)',
              }}
            />
            <button
              type="button"
              onClick={() => void loadNetwork(lookupId)}
              style={{
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '7px 14px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                background: 'var(--caelus-ink-primary)',
                color: 'var(--caelus-surface-primary, #000000)',
              }}
            >
              {copy.lookupBtn}
            </button>
          </div>

          {myStations && myStations.stations.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px' }}>
              {myStations.stations.map((st) => (
                <div
                  key={st.station_id}
                  style={{
                    borderRadius: '0px',
                    border: '1px solid var(--caelus-border-subtle)',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="caelus-telemetry-num" style={{ fontWeight: 700, fontSize: '13px' }}>
                      {st.label}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700 }}>
                      {st.status === 'active' ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
                      {st.status === 'active' ? copy.statusActive : copy.statusQuarantined}
                    </span>
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)' }}>
                    {`${st.station_id} · ${kindLabel(st.station_kind)}`}
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '12px' }}>
                    {`${copy.avgVesselsLabel}: ${st.avg_vessels_per_day_7d} / ${myStations.thresholds.min_avg_vessels_per_day}`}
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '12px' }}>
                    {`${copy.uptimeLabel}: ${st.uptime_7d_pct}% / ${myStations.thresholds.min_uptime_7d_pct}%`}
                  </div>
                  <div style={{ fontSize: '12px', fontWeight: 700 }}>
                    {st.pro_unlocked ? copy.proUnlockedBadge : copy.proInProgressBadge}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div
            style={{
              borderRadius: '0px',
              border: '1px solid var(--caelus-border-subtle)',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', fontWeight: 700 }}>{copy.setupHeading}</span>
              <button
                type="button"
                onClick={handleCopyCommand}
                style={{
                  borderRadius: '0px',
                  border: '1px solid var(--caelus-border-subtle)',
                  padding: '5px 10px',
                  fontSize: '11px',
                  cursor: 'pointer',
                  background: 'transparent',
                  color: 'var(--caelus-ink-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? copy.copiedBtn : copy.copyCmdBtn}</span>
              </button>
            </div>
            <pre
              className="caelus-telemetry-num"
              style={{
                margin: 0,
                padding: '10px',
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-subtle)',
                fontSize: '11px',
                overflowX: 'auto',
                whiteSpace: 'pre-wrap',
              }}
            >
              {cliSnippet}
            </pre>
            <div style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)' }}>
              {copy.setupSub}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
