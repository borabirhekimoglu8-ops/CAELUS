import React, { useEffect, useState } from 'react';
import { ShieldAlert, Activity, Edit3, RotateCcw, CheckCircle2, Radio, RefreshCw } from 'lucide-react';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import {
  useI18n,
  localizeFeedModeLabel,
  localizeFeedName,
  localizeResearchCitationText,
  localizeStraitName,
  localizeStraitTreaty,
  type CaelusLocale,
} from '../i18n';
import { useCarbonDaemonStore } from '../modules/carbonDaemonStore';
import { sha256HexSync } from '../core/provenance';
import { CaelusNetworkPanel } from './CaelusNetworkPanel';
import {
  fetchLiveFeedsStatus,
  fetchLiveResearchCitations,
  fetchLiveStraitsSummary,
  fetchLiveTrafficVessels,
  type LiveFeedsStatusPayload,
  type LiveResearchCitation,
  type LiveStraitCorridorItem,
  type LiveStraitsPayload,
  type LiveTrafficPayload,
} from '../services/liveMaritimeFeeds';

export interface ChokepointOperatorOverride {
  id: string;
  waitHoursNorthbound: number;
  waitHoursSouthbound: number;
  surfaceCurrentKnots: number;
  dailyTransits: number;
  riskLevel: 'normal' | 'elevated' | 'high';
  noteText: string;
  sourceUri: string;
  sha256Hex: string;
  updatedAtIso: string;
}

const IDB_CHOKEPOINT_OVERRIDES_KEY = 'caelus:worldmonitor_chokepoint_overrides:v1';

const UI_COPY: Record<
  CaelusLocale,
  {
    kpiCorridorVessels: string;
    kpiAisTargets: string;
    kpiWaveHeight: string;
    kpiFeedSync: string;
    chokepointHeading: string;
    liveModeBadge: string;
    offlineCachePrefix: string;
    awaitingLiveBadge: string;
    awaitingLiveDetail: string;
    refreshBtn: string;
    operatorEditBadge: string;
    editBtn: string;
    resetBtn: string;
    saveProofBtn: string;
    cancelBtn: string;
    sourceLabel: string;
    sourcePlaceholder: string;
    noteLabel: string;
    waitNbLabel: string;
    waitSbLabel: string;
    waitLabel: string;
    currentLabel: string;
    transitsLabel: string;
    riskLabel: string;
    hourUnit: string;
    knotsUnit: string;
    noticesHeading: string;
    noticesEmpty: string;
    sourceRequiredError: string;
    noLiveStraitsYet: string;
    feedsStatusHeading: string;
  }
> = {
  tr: {
    kpiCorridorVessels: 'Boğaz Koridoru Canlı Gemi',
    kpiAisTargets: 'Canlı AIS / NMEA Hedef',
    kpiWaveHeight: 'Anlamlı Dalga Yüksekliği (Hs)',
    kpiFeedSync: 'Canlı Veri Kaynağı Durumu',
    chokepointHeading: 'Canlı Boğaz ve Stratejik Koridor İzleme (VTS / AIS)',
    liveModeBadge: 'CANLI',
    offlineCachePrefix: 'ÇEVRİMDIŞI ÖNBELLEK',
    awaitingLiveBadge: 'CANLI VERİ BEKLENİYOR',
    awaitingLiveDetail: 'Statik demo verisi gösterilmez — Yerel istasyon bağlandığında gerçek zamanlı akar.',
    refreshBtn: 'Canlı Yenile',
    operatorEditBadge: 'Yerel Kasa Düzenlemesi',
    editBtn: 'Kaynaklı Düzenle',
    resetBtn: 'Canlıya Sıfırla',
    saveProofBtn: 'SHA-256 Kanıtla Kaydet',
    cancelBtn: 'Vazgeç',
    sourceLabel: 'KAYNAK ADRESİ / BÜLTEN KODU (ZORUNLU)',
    sourcePlaceholder: 'Örn. navtex://TR-2026-041 veya https://...',
    noteLabel: 'OPERASYONEL NOT',
    waitNbLabel: 'Kuzey Bekleme (sa)',
    waitSbLabel: 'Güney Bekleme (sa)',
    waitLabel: 'Kuzey / Güney Bekleme',
    currentLabel: 'Yüzey Akıntısı',
    transitsLabel: '60 NM İçi Gemi',
    riskLabel: 'Risk',
    hourUnit: 'sa',
    knotsUnit: 'kn',
    noticesHeading: 'Canlı Denizcilik Mevzuat, VTS & Metocean Kaynakları',
    noticesEmpty: 'Canlı araştırma ajanı çıktısı henüz eşlenmedi — Yenile ile çekin.',
    sourceRequiredError: 'Kaynak adresi veya resmi bülten kodu zorunludur.',
    noLiveStraitsYet:
      'Henüz canlı boğaz verisi eşlenmedi. Yerel istasyon (caelus_daemon) çalıştırıldığında İstanbul, Çanakkale, Ege ve küresel boğaz verileri SHA-256 kanıtıyla otomatik dolar.',
    feedsStatusHeading: 'Aktif Veri Akışları ve SHA-256 Kanıt Defteri',
  },
  en: {
    kpiCorridorVessels: 'Live Corridor Vessels',
    kpiAisTargets: 'Live AIS / NMEA Targets',
    kpiWaveHeight: 'Significant Wave Height (Hs)',
    kpiFeedSync: 'Live Feed Synchronization',
    chokepointHeading: 'Live Strait & Chokepoint Monitoring (VTS / AIS)',
    liveModeBadge: 'LIVE',
    offlineCachePrefix: 'OFFLINE CACHE',
    awaitingLiveBadge: 'AWAITING LIVE FEED',
    awaitingLiveDetail: 'Zero static demo metrics — streams live upon local station connection.',
    refreshBtn: 'Refresh Live',
    operatorEditBadge: 'Local Vault Override',
    editBtn: 'Edit with Proof',
    resetBtn: 'Reset to Live',
    saveProofBtn: 'Save with SHA-256 Proof',
    cancelBtn: 'Cancel',
    sourceLabel: 'SOURCE URI / BULLETIN CODE (REQUIRED)',
    sourcePlaceholder: 'e.g. navtex://TR-2026-041 or https://...',
    noteLabel: 'OPERATIONAL NOTE',
    waitNbLabel: 'Northbound (h)',
    waitSbLabel: 'Southbound (h)',
    waitLabel: 'NB / SB Wait',
    currentLabel: 'Surface Current',
    transitsLabel: 'Vessels < 60 NM',
    riskLabel: 'Risk',
    hourUnit: 'h',
    knotsUnit: 'kn',
    noticesHeading: 'Live Maritime Regulatory, VTS & Metocean Sources',
    noticesEmpty: 'No live research citations cached yet — click Refresh Live.',
    sourceRequiredError: 'Source URI or official bulletin reference is required.',
    noLiveStraitsYet:
      'No live strait feed synced yet. Start local station (caelus_daemon) to stream live Turkish Straits and global chokepoint metrics sealed with SHA-256.',
    feedsStatusHeading: 'Active Data Feeds & SHA-256 Provenance Ledger',
  },
  el: {
    kpiCorridorVessels: 'Ζωντανά Πλοία Στενών',
    kpiAisTargets: 'Στόχοι AIS / NMEA',
    kpiWaveHeight: 'Ύψος Κύματος (Hs)',
    kpiFeedSync: 'Κατάσταση Ροής Δεδομένων',
    chokepointHeading: 'Ζωντανή Παρακολούθηση Στενών & Διαύλων (VTS / AIS)',
    liveModeBadge: 'ΖΩΝΤΑΝΑ',
    offlineCachePrefix: 'ΠΡΟΣΩΡΙΝΗ ΜΝΗΜΗ ΕΚΤΟΣ ΣΥΝΔΕΣΗΣ',
    awaitingLiveBadge: 'ΑΝΑΜΟΝΗ ΖΩΝΤΑΝΗΣ ΡΟΗΣ',
    awaitingLiveDetail: 'Χωρίς στατικά δεδομένα — ενημερώνεται ζωντανά από τον τοπικό σταθμό.',
    refreshBtn: 'Ανανέωση',
    operatorEditBadge: 'Τοπική Ενημέρωση Θυρίδας',
    editBtn: 'Επεξεργασία με Πηγή',
    resetBtn: 'Επαναφορά',
    saveProofBtn: 'Αποθήκευση SHA-256',
    cancelBtn: 'Άκυρο',
    sourceLabel: 'ΠΗΓΗ / ΚΩΔΙΚΟΣ ΑΓΓΕΛΙΑΣ (ΥΠΟΧΡΕΩΤΙΚΟ)',
    sourcePlaceholder: 'π.χ. navtex://GR-2026-14',
    noteLabel: 'ΕΠΙΧΕΙΡΗΣΙΑΚΗ ΣΗΜΕΙΩΣΗ',
    waitNbLabel: 'Είσοδος (ω)',
    waitSbLabel: 'Έξοδος (ω)',
    waitLabel: 'Αναμονή Εισόδου / Εξόδου',
    currentLabel: 'Επιφανειακό Ρεύμα',
    transitsLabel: 'Πλοία < 60 NM',
    riskLabel: 'Κίνδυνος',
    hourUnit: 'ω',
    knotsUnit: 'kn',
    noticesHeading: 'Ζωντανές Ναυτιλιακές Πηγές & Αγγελίες',
    noticesEmpty: 'Δεν υπάρχουν ακόμη καταχωρήσεις — πατήστε Ανανέωση.',
    sourceRequiredError: 'Απαιτείται πηγή ή κωδικός αγγελίας.',
    noLiveStraitsYet: 'Αναμονή ζωντανής ροής από τον τοπικό σταθμό (caelus_daemon).',
    feedsStatusHeading: 'Ενεργές Ροές Δεδομένων & SHA-256',
  },
  fr: {
    kpiCorridorVessels: 'Navires en Corridor (Direct)',
    kpiAisTargets: 'Cibles AIS / NMEA',
    kpiWaveHeight: 'Hauteur de Houle (Hs)',
    kpiFeedSync: 'Synchronisation des Flux',
    chokepointHeading: 'Surveillance en Direct des Détroits (VTS / AIS)',
    liveModeBadge: 'EN DIRECT',
    offlineCachePrefix: 'CACHE HORS LIGNE',
    awaitingLiveBadge: 'EN ATTENTE DE FLUX DIRECT',
    awaitingLiveDetail: 'Aucune donnée statique — flux alimenté en direct par la station locale.',
    refreshBtn: 'Actualiser',
    operatorEditBadge: 'Mise à jour coffre local',
    editBtn: 'Modifier avec preuve',
    resetBtn: 'Réinitialiser',
    saveProofBtn: 'Enregistrer SHA-256',
    cancelBtn: 'Annuler',
    sourceLabel: 'URI SOURCE / CODE AVIS (OBLIGATOIRE)',
    sourcePlaceholder: 'ex. navtex://FR-2026-09',
    noteLabel: 'NOTE OPÉRATIONNELLE',
    waitNbLabel: 'Nord (h)',
    waitSbLabel: 'Sud (h)',
    waitLabel: 'Attente Nord / Sud',
    currentLabel: 'Courant de surface',
    transitsLabel: 'Navires < 60 NM',
    riskLabel: 'Risque',
    hourUnit: 'h',
    knotsUnit: 'nd',
    noticesHeading: 'Sources Réglementaires, VTS & Météo-Océan en Direct',
    noticesEmpty: 'Aucune citation en direct chargée — cliquez sur Actualiser.',
    sourceRequiredError: 'Une source officielle est obligatoire.',
    noLiveStraitsYet: 'En attente des flux directs de la station locale (caelus_daemon).',
    feedsStatusHeading: 'Flux Actifs & Registre SHA-256',
  },
};

function hasIdb(): boolean {
  return typeof indexedDB !== 'undefined';
}

export function buildChokepointOverrideRecord(params: {
  id: string;
  waitHoursNorthbound: number;
  waitHoursSouthbound: number;
  surfaceCurrentKnots: number;
  dailyTransits: number;
  riskLevel: 'normal' | 'elevated' | 'high';
  noteText: string;
  sourceUri: string;
}): ChokepointOperatorOverride {
  const updatedAtIso = new Date().toISOString();
  const canonical = JSON.stringify({
    id: params.id,
    waitHoursNorthbound: params.waitHoursNorthbound,
    waitHoursSouthbound: params.waitHoursSouthbound,
    surfaceCurrentKnots: params.surfaceCurrentKnots,
    dailyTransits: params.dailyTransits,
    riskLevel: params.riskLevel,
    noteText: params.noteText.trim(),
    sourceUri: params.sourceUri.trim(),
    updatedAtIso,
  });
  return {
    ...params,
    noteText: params.noteText.trim(),
    sourceUri: params.sourceUri.trim(),
    sha256Hex: sha256HexSync(canonical),
    updatedAtIso,
  };
}

export const WorldMonitorTab: React.FC = () => {
  const { locale, t } = useI18n();
  const daemonState = useCarbonDaemonStore();
  const ui = UI_COPY[locale] ?? UI_COPY.en;

  const [overrides, setOverrides] = useState<Record<string, ChokepointOperatorOverride>>({});
  const [feedsStatus, setFeedsStatus] = useState<LiveFeedsStatusPayload | null>(null);
  const [straitsPayload, setStraitsPayload] = useState<LiveStraitsPayload | null>(null);
  const [trafficPayload, setTrafficPayload] = useState<LiveTrafficPayload | null>(null);
  const [citations, setCitations] = useState<LiveResearchCitation[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNb, setDraftNb] = useState('');
  const [draftSb, setDraftSb] = useState('');
  const [draftCurrent, setDraftCurrent] = useState('');
  const [draftTransits, setDraftTransits] = useState('');
  const [draftRisk, setDraftRisk] = useState<'normal' | 'elevated' | 'high'>('normal');
  const [draftNote, setDraftNote] = useState('');
  const [draftSource, setDraftSource] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (hasIdb()) {
      idbGet<Record<string, ChokepointOperatorOverride>>(IDB_CHOKEPOINT_OVERRIDES_KEY)
        .then((stored) => {
          if (active && stored && typeof stored === 'object') {
            setOverrides(stored);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, []);

  const refreshAllLiveFeeds = async () => {
    setLoading(true);
    try {
      const [feeds, straits, traffic, research] = await Promise.all([
        fetchLiveFeedsStatus(),
        fetchLiveStraitsSummary(),
        fetchLiveTrafficVessels(),
        fetchLiveResearchCitations('', 'all'),
      ]);
      setFeedsStatus(feeds);
      setStraitsPayload(straits);
      setTrafficPayload(traffic);
      setCitations(Array.isArray(research?.citations) ? research.citations : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshAllLiveFeeds();
  }, [daemonState.connected]);

  const startEditing = (st: LiveStraitCorridorItem) => {
    const ov = overrides[st.id];
    setEditingId(st.id);
    setDraftNb(String(ov?.waitHoursNorthbound ?? st.wait_hours_northbound));
    setDraftSb(String(ov?.waitHoursSouthbound ?? st.wait_hours_southbound));
    setDraftCurrent(String(ov?.surfaceCurrentKnots ?? st.surface_current_knots));
    setDraftTransits(String(ov?.dailyTransits ?? st.vessels_within_60nm));
    setDraftRisk(ov?.riskLevel ?? st.risk_level);
    setDraftNote(ov?.noteText ?? st.governing_treaty);
    setDraftSource(ov?.sourceUri ?? st.source_url);
    setFormError(null);
  };

  const handleSaveOverride = async (id: string) => {
    if (!draftSource.trim()) {
      setFormError(ui.sourceRequiredError);
      return;
    }
    const record = buildChokepointOverrideRecord({
      id,
      waitHoursNorthbound: Math.max(0, Number(draftNb) || 0),
      waitHoursSouthbound: Math.max(0, Number(draftSb) || 0),
      surfaceCurrentKnots: Math.max(0, Number(draftCurrent) || 0),
      dailyTransits: Math.max(0, Math.round(Number(draftTransits) || 0)),
      riskLevel: draftRisk,
      noteText: draftNote,
      sourceUri: draftSource,
    });
    const next = { ...overrides, [id]: record };
    setOverrides(next);
    setEditingId(null);
    setFormError(null);
    if (hasIdb()) {
      await idbSet(IDB_CHOKEPOINT_OVERRIDES_KEY, next).catch(() => {});
    }
  };

  const handleResetOverride = async (id: string) => {
    const next = { ...overrides };
    delete next[id];
    setOverrides(next);
    if (hasIdb()) {
      await idbSet(IDB_CHOKEPOINT_OVERRIDES_KEY, next).catch(() => {});
    }
  };

  const isLive = Boolean(daemonState.connected && feedsStatus?.daemon_live && !feedsStatus?.isOfflineCache);
  const lastLiveIso = straitsPayload?.lastLiveAt ?? feedsStatus?.lastLiveAt ?? null;
  const lastLiveLabel =
    locale === 'tr' ? 'Son Canlı' : locale === 'el' ? 'Τελευταία' : locale === 'fr' ? 'Dernier direct' : 'Last Live';
  const syncStatusBadge = isLive
    ? `${ui.liveModeBadge} · ${feedsStatus?.fetched_at ?? ''}`
    : lastLiveIso
      ? `${ui.offlineCachePrefix} (${lastLiveLabel}: ${lastLiveIso})`
      : ui.awaitingLiveBadge;

  const localizeFeedMode = (rawMode: string | undefined): string =>
    localizeFeedModeLabel(rawMode, locale);

  const localizeFeedTitle = (id: string, fallbackName: string): string =>
    localizeFeedName(id, fallbackName, locale);

  const liveKpis = [
    {
      label: ui.kpiCorridorVessels,
      val: straitsPayload ? String(straitsPayload.total_vessels_in_corridors) : '—',
      sub: straitsPayload?.source_url || ui.awaitingLiveBadge,
    },
    {
      label: ui.kpiAisTargets,
      val: trafficPayload ? `${trafficPayload.vessel_count} (${localizeFeedMode(trafficPayload.source_mode)})` : '—',
      sub: trafficPayload?.fetched_at || ui.awaitingLiveBadge,
    },
    {
      label: ui.kpiWaveHeight,
      val:
        typeof straitsPayload?.significant_wave_m === 'number'
          ? `${straitsPayload.significant_wave_m.toFixed(2)} m`
          : '—',
      sub: 'CMEMS / NDBC',
    },
    {
      label: ui.kpiFeedSync,
      val: isLive ? ui.liveModeBadge : ui.offlineCachePrefix,
      sub: lastLiveIso ? lastLiveIso.slice(0, 19).replace('T', ' ') + ' UTC' : ui.awaitingLiveBadge,
    },
  ];

  const straitsList = Array.isArray(straitsPayload?.straits) ? straitsPayload.straits : [];

  return (
    <div
      data-testid="worldmonitor-tab"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        paddingBottom: '28px',
      }}
    >
      {/* Live KPI Grid (100% Daemon / Cached Live — Zero Hardcoded Demo Numbers) */}
      <div
        data-testid="worldmonitor-live-kpis"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(180px, 1fr))',
          gap: '12px',
        }}
      >
        {liveKpis.map((kpi, idx) => (
          <div
            key={idx}
            className="caelus-frosted-panel"
            style={{
              borderRadius: '0px',
              padding: '14px 16px',
              border: '1px solid var(--caelus-border-subtle)',
            }}
          >
            <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {kpi.label}
            </div>
            <div
              className="caelus-telemetry-num"
              style={{
                fontSize: '20px',
                fontWeight: 700,
                color: 'var(--caelus-ink-primary)',
                margin: '6px 0 4px',
              }}
            >
              {kpi.val}
            </div>
            <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: 'var(--caelus-accent-cyan)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {kpi.sub}
            </div>
          </div>
        ))}
      </div>

      {/* CAELUS Ağı — Public Coverage Map & My Station Contributor Programme */}
      <CaelusNetworkPanel />

      {/* Live Straits & Chokepoints Matrix */}
      <div
        className="caelus-frosted-panel"
        style={{
          borderRadius: '0px',
          padding: '18px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '9px',
            marginBottom: '14px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
            <Activity size={17} color="var(--caelus-accent-cyan)" />
            <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
              {ui.chokepointHeading}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              data-testid="worldmonitor-reference-badge"
              style={{
                fontSize: '12px',
                padding: '3px 9px',
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-subtle)',
                color: isLive ? '#34D399' : 'var(--caelus-ink-muted)',
                fontWeight: 600,
              }}
            >
              {syncStatusBadge}
            </span>
            {isLive && (
              <span
                data-testid="worldmonitor-live-feed-badge"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '12px',
                  padding: '3px 9px',
                  borderRadius: '0px',
                  border: '1px solid rgba(52, 211, 153, 0.55)',
                  background: 'rgba(16, 185, 129, 0.14)',
                  color: '#34D399',
                  fontWeight: 700,
                }}
              >
                <Radio size={11} />
                <span>{`/api/v1/traffic/straits · ${straitsList.length}`}</span>
              </span>
            )}
            <button
              type="button"
              data-testid="worldmonitor-refresh-btn"
              onClick={() => void refreshAllLiveFeeds()}
              className="caelus-btn-ghost"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 10px',
                fontSize: '12px',
                borderRadius: '0px',
              }}
            >
              <RefreshCw size={12} className={loading ? 'caelus-spin' : undefined} />
              <span>{ui.refreshBtn}</span>
            </button>
          </div>
        </div>

        {straitsList.length === 0 ? (
          <div
            data-testid="worldmonitor-empty-live-state"
            style={{
              padding: '18px',
              border: '1px solid var(--caelus-border-subtle)',
              background: 'rgba(0, 0, 0, 0.45)',
              color: 'var(--caelus-ink-secondary)',
              fontSize: '12.5px',
              lineHeight: 1.5,
            }}
          >
            <div>{ui.noLiveStraitsYet}</div>
            <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)', marginTop: '6px' }}>
              {ui.awaitingLiveDetail}
            </div>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
            {straitsList.map((st) => {
              const ov = overrides[st.id];
              const waitNb = ov?.waitHoursNorthbound ?? st.wait_hours_northbound;
              const waitSb = ov?.waitHoursSouthbound ?? st.wait_hours_southbound;
              const currentKt = ov?.surfaceCurrentKnots ?? st.surface_current_knots;
              const transits = ov?.dailyTransits ?? st.vessels_within_60nm;
              const risk = ov?.riskLevel ?? st.risk_level;
              const noteText = ov?.noteText ?? localizeStraitTreaty(st.id, st.governing_treaty, locale);
              const isEditing = editingId === st.id;

              return (
                <div
                  key={st.id}
                  data-testid={`chokepoint-card-${st.id}`}
                  style={{
                    background: 'rgba(5, 10, 18, 0.85)',
                    border: '1px solid var(--caelus-border-subtle)',
                    borderLeft: `3px solid ${
                      risk === 'high' ? '#F87171' : risk === 'elevated' ? '#FBBF24' : '#38BDF8'
                    }`,
                    borderRadius: '0px',
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                        {localizeStraitName(st.id, st.name, locale)}
                      </div>
                      <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>
                        {`${st.center_lat_deg.toFixed(2)}°N · ${st.center_lon_deg.toFixed(2)}°E · ${localizeFeedMode(st.mode)} · SHA-256:${st.sha256.slice(0, 10)}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid={`chokepoint-edit-btn-${st.id}`}
                      onClick={() => (isEditing ? setEditingId(null) : startEditing(st))}
                      title={ui.editBtn}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 8px',
                        borderRadius: '0px',
                        border: '1px solid var(--caelus-border-strong)',
                        background: '#000000',
                        color: '#E2E8F0',
                        fontSize: '12px',
                        cursor: 'pointer',
                      }}
                    >
                      <Edit3 size={11} />
                      <span>{ui.editBtn}</span>
                    </button>
                  </div>

                  {ov && (
                    <div
                      data-testid={`chokepoint-provenance-${st.id}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        flexWrap: 'wrap',
                        background: 'rgba(16, 185, 129, 0.12)',
                        border: '1px solid rgba(52, 211, 153, 0.45)',
                        borderRadius: '0px',
                        padding: '5px 8px',
                        fontSize: '12px',
                        color: '#6EE7B7',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <CheckCircle2 size={11} />
                        <span>{`${ui.operatorEditBadge} • ${ov.sourceUri} • SHA-256: ${ov.sha256Hex.slice(0, 12)}`}</span>
                      </span>
                      <button
                        type="button"
                        data-testid={`chokepoint-reset-btn-${st.id}`}
                        onClick={() => void handleResetOverride(st.id)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px',
                          background: 'transparent',
                          border: 'none',
                          color: '#FCD34D',
                          fontSize: '12px',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        <RotateCcw size={10} />
                        <span>{ui.resetBtn}</span>
                      </button>
                    </div>
                  )}

                  {isEditing ? (
                    <div
                      data-testid={`chokepoint-edit-form-${st.id}`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        background: '#0A0F18',
                        border: '1px solid var(--caelus-border-strong)',
                        borderRadius: '0px',
                        padding: '10px',
                      }}
                    >
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                        <label style={{ fontSize: '12px', color: '#94A3B8' }}>
                          {ui.waitNbLabel}
                          <input type="number" step="0.1" value={draftNb} onChange={(e) => setDraftNb(e.target.value)} className="caelus-input" style={{ width: '100%', padding: '4px 6px', fontSize: '12px', marginTop: '2px' }} />
                        </label>
                        <label style={{ fontSize: '12px', color: '#94A3B8' }}>
                          {ui.waitSbLabel}
                          <input type="number" step="0.1" value={draftSb} onChange={(e) => setDraftSb(e.target.value)} className="caelus-input" style={{ width: '100%', padding: '4px 6px', fontSize: '12px', marginTop: '2px' }} />
                        </label>
                        <label style={{ fontSize: '12px', color: '#94A3B8' }}>
                          {ui.currentLabel}
                          <input type="number" step="0.1" value={draftCurrent} onChange={(e) => setDraftCurrent(e.target.value)} className="caelus-input" style={{ width: '100%', padding: '4px 6px', fontSize: '12px', marginTop: '2px' }} />
                        </label>
                        <label style={{ fontSize: '12px', color: '#94A3B8' }}>
                          {ui.transitsLabel}
                          <input type="number" value={draftTransits} onChange={(e) => setDraftTransits(e.target.value)} className="caelus-input" style={{ width: '100%', padding: '4px 6px', fontSize: '12px', marginTop: '2px' }} />
                        </label>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1.7fr 0.7fr', gap: '6px' }}>
                        <label style={{ fontSize: '12px', color: '#94A3B8' }}>
                          {ui.sourceLabel}
                          <input type="text" data-testid={`chokepoint-source-input-${st.id}`} value={draftSource} onChange={(e) => setDraftSource(e.target.value)} placeholder={ui.sourcePlaceholder} className="caelus-input" style={{ width: '100%', padding: '5px 7px', fontSize: '12px', marginTop: '2px' }} />
                        </label>
                        <label style={{ fontSize: '12px', color: '#94A3B8' }}>
                          {ui.riskLabel}
                          <select value={draftRisk} onChange={(e) => setDraftRisk(e.target.value as 'normal' | 'elevated' | 'high')} className="caelus-input" style={{ width: '100%', padding: '5px 7px', fontSize: '12px', marginTop: '2px' }}>
                            <option value="normal">{t('ui.riskNormal')}</option>
                            <option value="elevated">{t('ui.riskElevated')}</option>
                            <option value="high">{t('ui.riskHigh')}</option>
                          </select>
                        </label>
                      </div>
                      <label style={{ fontSize: '12px', color: '#94A3B8' }}>
                        {ui.noteLabel}
                        <input type="text" value={draftNote} onChange={(e) => setDraftNote(e.target.value)} className="caelus-input" style={{ width: '100%', padding: '5px 7px', fontSize: '12px', marginTop: '2px' }} />
                      </label>
                      {formError && <div style={{ fontSize: '12px', color: '#F87171' }}>{formError}</div>}
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                        <button type="button" onClick={() => setEditingId(null)} className="caelus-btn-ghost" style={{ padding: '4px 9px', fontSize: '12px', cursor: 'pointer' }}>{ui.cancelBtn}</button>
                        <button type="button" data-testid={`chokepoint-save-btn-${st.id}`} onClick={() => void handleSaveOverride(st.id)} className="caelus-btn-primary" style={{ padding: '4px 10px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>{ui.saveProofBtn}</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', fontSize: '12px' }}>
                        <div style={{ background: '#000000', border: '1px solid #222222', padding: '7px 9px' }}>
                          <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>{ui.waitLabel}</div>
                          <div className="caelus-telemetry-num" style={{ color: 'var(--caelus-ink-primary)', fontWeight: 600 }}>
                            {`${waitNb} ${ui.hourUnit} / ${waitSb} ${ui.hourUnit}`}
                          </div>
                        </div>
                        <div style={{ background: '#000000', border: '1px solid #222222', padding: '7px 9px' }}>
                          <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>{ui.currentLabel}</div>
                          <div className="caelus-telemetry-num" style={{ color: 'var(--caelus-ink-primary)', fontWeight: 600 }}>
                            {`${currentKt} ${ui.knotsUnit}`}
                          </div>
                        </div>
                        <div style={{ background: '#000000', border: '1px solid #222222', padding: '7px 9px' }}>
                          <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>{ui.transitsLabel}</div>
                          <div className="caelus-telemetry-num" style={{ color: 'var(--caelus-ink-primary)', fontWeight: 700 }}>
                            {transits}
                          </div>
                        </div>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)', lineHeight: 1.45 }}>
                        {noteText}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Feed Provenance Table */}
      {feedsStatus && Array.isArray(feedsStatus.feeds) && feedsStatus.feeds.length > 0 && (
        <div className="caelus-frosted-panel" style={{ borderRadius: '0px', padding: '16px' }}>
          <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)', marginBottom: '10px' }}>
            {ui.feedsStatusHeading}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {feedsStatus.feeds.map((f) => (
              <div
                key={f.id}
                className="caelus-telemetry-num"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '8px 10px',
                  background: '#000000',
                  border: '1px solid #222222',
                  fontSize: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontWeight: 700, color: '#FFFFFF' }}>{localizeFeedTitle(f.id, f.name)}</span>
                <span style={{ color: '#94A3B8' }}>{`${f.source_url} · ${f.fetched_at.slice(0, 19)}`}</span>
                <span style={{ color: f.mode.includes('CANLI') || f.mode.toUpperCase().includes('LIVE') ? '#4ADE80' : '#FBBF24', fontWeight: 700 }}>
                  {localizeFeedMode(f.mode)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Research & Regulatory Notices */}
      <div className="caelus-frosted-panel" style={{ borderRadius: '0px', padding: '18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '12px' }}>
          <ShieldAlert size={17} color="var(--caelus-accent-cyan)" />
          <span style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
            {ui.noticesHeading}
          </span>
        </div>

        {citations.length === 0 ? (
          <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>{ui.noticesEmpty}</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {citations.map((cit) => {
              const locCit = localizeResearchCitationText(cit, locale);
              return (
              <div
                key={cit.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  background: '#000000',
                  border: '1px solid #222222',
                  borderRadius: '0px',
                  padding: '10px 14px',
                }}
              >
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#FFFFFF' }}>
                    <a
                      href={cit.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: '#7DD3FC', textDecoration: 'underline' }}
                    >
                      {locCit.title}
                    </a>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)', marginTop: '3px' }}>
                    {locCit.summary}
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#94A3B8', marginTop: '4px' }}>
                    {`${cit.fetched_at.slice(0, 19)} UTC · SHA-256: ${cit.sha256.slice(0, 16)} · ${locCit.mode}`}
                  </div>
                </div>
                <span
                  style={{
                    whiteSpace: 'nowrap',
                    fontSize: '12px',
                    padding: '3px 8px',
                    borderRadius: '0px',
                    border: '1px solid #333333',
                    background: '#00205B',
                    color: '#FFFFFF',
                    textTransform: 'uppercase',
                  }}
                >
                  {cit.category}
                </span>
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
