import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, Globe, RefreshCw } from 'lucide-react';
import type { ChokepointSummary } from '../../domain/portwatch/portwatch';

interface ChokepointsApiPayload {
  ok: boolean;
  count: number;
  disrupted_count: number;
  estimate_label: string;
  source_url: string;
  fetched_at: string;
  chokepoints: ChokepointSummary[];
}

interface Copy {
  title: string;
  subtitle: string;
  loading: string;
  unavailable: string;
  retry: string;
  filterAll: string;
  filterDisrupted: string;
  colName: string;
  colAvg7d: string;
  colBaseline: string;
  colDelta: string;
  colZScore: string;
  colStatus: string;
  colDate: string;
  statusDisruptedDrop: string;
  statusDisruptedSurge: string;
  statusNormal: string;
  sourceNote: string;
  noRows: string;
  disruptedSummary: (n: number) => string;
}

const COPY: Record<'tr' | 'en' | 'el' | 'fr', Copy> = {
  tr: {
    title: 'Küresel Darboğazlar (24 Geçit · IMF PortWatch)',
    subtitle: 'Uydu AIS tahmini · 7 günlük ortalama ile 1 yıllık taban karşılaştırması (|z| > 2 aksama uyarısı)',
    loading: 'IMF PortWatch darboğaz verisi okunuyor...',
    unavailable: 'Küresel darboğaz verisine şu an ulaşılamadı.',
    retry: 'Yeniden dene',
    filterAll: 'Tümü (24)',
    filterDisrupted: 'Aksama (|z| > 2)',
    colName: 'Geçit',
    colAvg7d: '7g ort. / gün',
    colBaseline: '1y taban',
    colDelta: 'Fark',
    colZScore: 'z-skoru',
    colStatus: 'Durum',
    colDate: 'Son gün',
    statusDisruptedDrop: 'DÜŞÜŞ AKSAMASI',
    statusDisruptedSurge: 'YOĞUNLUK ARTIŞI',
    statusNormal: 'Normal',
    sourceNote: 'Kaynak: IMF PortWatch / UN Global Platform (uydu AIS tahmini · ticari olmayan bilgi amaçlı)',
    noRows: 'Bu filtrede darboğaz yok.',
    disruptedSummary: (n) => (n > 0 ? `${n} darboğazda aksama` : 'Aksama tespit edilmedi'),
  },
  en: {
    title: 'Global Chokepoints (24 Passages · IMF PortWatch)',
    subtitle: 'Estimate from satellite AIS · 7-day average vs 1-year baseline (|z| > 2 disruption flag)',
    loading: 'Loading IMF PortWatch chokepoint data...',
    unavailable: 'Global chokepoint feed is currently unavailable.',
    retry: 'Try again',
    filterAll: 'All (24)',
    filterDisrupted: 'Disrupted (|z| > 2)',
    colName: 'Chokepoint',
    colAvg7d: '7d avg / day',
    colBaseline: '1y baseline',
    colDelta: 'Delta',
    colZScore: 'z-score',
    colStatus: 'Status',
    colDate: 'Latest day',
    statusDisruptedDrop: 'DISRUPTION DROP',
    statusDisruptedSurge: 'TRAFFIC SURGE',
    statusNormal: 'Normal',
    sourceNote: 'Source: IMF PortWatch / UN Global Platform (estimate from satellite AIS)',
    noRows: 'No chokepoints match this filter.',
    disruptedSummary: (n) => (n > 0 ? `${n} disrupted` : 'No disruptions flagged'),
  },
  el: {
    title: 'Παγκόσμια Στενά Διέλευσης (24 · IMF PortWatch)',
    subtitle: 'Εκτίμηση δορυφορικού AIS · μέσος όρος 7 ημερών έναντι βάσης 1 έτους (|z| > 2)',
    loading: 'Φόρτωση δεδομένων IMF PortWatch...',
    unavailable: 'Τα παγκόσμια δεδομένα στενών δεν είναι διαθέσιμα αυτή τη στιγμή.',
    retry: 'Δοκιμάστε ξανά',
    filterAll: 'Όλα (24)',
    filterDisrupted: 'Διαταραχή (|z| > 2)',
    colName: 'Δίαυλος',
    colAvg7d: 'ΜΟ 7ημ / ημέρα',
    colBaseline: 'Βάση 1 έτους',
    colDelta: 'Μεταβολή',
    colZScore: 'z-score',
    colStatus: 'Κατάσταση',
    colDate: 'Τελ. ημέρα',
    statusDisruptedDrop: 'ΠΤΩΣΗ ΔΙΕΛΕΥΣΗΣ',
    statusDisruptedSurge: 'ΑΥΞΗΣΗ ΚΙΝΗΣΗΣ',
    statusNormal: 'Κανονική',
    sourceNote: 'Πηγή: IMF PortWatch / UN Global Platform (εκτίμηση από δορυφορικό AIS)',
    noRows: 'Κανένα στενό δεν ταιριάζει με το φίλτρο.',
    disruptedSummary: (n) => (n > 0 ? `${n} με διαταραχή` : 'Χωρίς διαταραχές'),
  },
  fr: {
    title: 'Points de passage mondiaux (24 · IMF PortWatch)',
    subtitle: 'Estimation AIS satellitaire · moyenne 7 j vs référence 1 an (alerte si |z| > 2)',
    loading: 'Chargement des données IMF PortWatch...',
    unavailable: 'Flux mondial des détroits indisponible pour le moment.',
    retry: 'Réessayer',
    filterAll: 'Tous (24)',
    filterDisrupted: 'Perturbés (|z| > 2)',
    colName: 'Point de passage',
    colAvg7d: 'Moy. 7j / j',
    colBaseline: 'Base 1 an',
    colDelta: 'Écart',
    colZScore: 'Score z',
    colStatus: 'État',
    colDate: 'Dernier jour',
    statusDisruptedDrop: 'BAISSE PERTURBÉE',
    statusDisruptedSurge: 'HAUSSE TRAFIC',
    statusNormal: 'Normal',
    sourceNote: 'Source : IMF PortWatch / UN Global Platform (estimation par AIS satellitaire)',
    noRows: 'Aucun passage ne correspond à ce filtre.',
    disruptedSummary: (n) => (n > 0 ? `${n} perturbés` : 'Aucune perturbation'),
  },
};

function localeKey(locale: string): 'tr' | 'en' | 'el' | 'fr' {
  if (locale === 'tr' || locale === 'el' || locale === 'fr') return locale;
  return 'en';
}

const isJsdom = () => typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');

export const GlobalChokepointsSection: React.FC<{ locale: string }> = ({ locale }) => {
  const c = COPY[localeKey(locale)];
  const [open, setOpen] = useState(false);
  const [onlyDisrupted, setOnlyDisrupted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [payload, setPayload] = useState<ChokepointsApiPayload | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (isJsdom()) return;
    setLoading(true);
    setFailed(false);
    try {
      const resp = await fetch('/api/v1/traffic/chokepoints', {
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) {
        setFailed(true);
        return;
      }
      const data = (await resp.json()) as ChokepointsApiPayload;
      setPayload(data);
      if (!data.ok && (!data.chokepoints || data.chokepoints.length === 0)) {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && !payload && !loading) {
      void load();
    }
  }, [open, payload, loading, load]);

  const rows = (payload?.chokepoints ?? []).filter((cp) => (onlyDisrupted ? cp.disruption : true));

  return (
    <details
      className="st-operator"
      data-testid="global-chokepoints-section"
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary>
        <ChevronDown size={14} />
        <Globe size={14} />
        <span>{c.title}</span>
        <em>
          {payload
            ? `${c.disruptedSummary(payload.disrupted_count)} · ${payload.estimate_label}`
            : c.subtitle}
        </em>
      </summary>

      <div className="st-operator-body" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`st-btn ${!onlyDisrupted ? 'is-on' : ''}`}
              onClick={() => setOnlyDisrupted(false)}
              data-testid="chokepoints-filter-all"
            >
              {c.filterAll}
            </button>
            <button
              type="button"
              className={`st-btn ${onlyDisrupted ? 'is-on' : ''}`}
              onClick={() => setOnlyDisrupted(true)}
              data-testid="chokepoints-filter-disrupted"
            >
              <AlertTriangle size={12} />
              <span>{c.filterDisrupted}</span>
            </button>
          </div>
          <button type="button" className="st-btn" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={12} className={loading ? 'st-spin' : ''} />
            <span>{c.retry}</span>
          </button>
        </div>

        {loading && <p className="st-muted">{c.loading}</p>}
        {failed && !loading && <p className="st-muted">{c.unavailable}</p>}

        {!loading && payload && (
          <>
            {rows.length === 0 ? (
              <p className="st-muted">{c.noRows}</p>
            ) : (
              <div className="st-scroll">
                <table className="st-table" data-testid="global-chokepoints-table">
                  <thead>
                    <tr>
                      <th>{c.colName}</th>
                      <th>{c.colAvg7d}</th>
                      <th>{c.colBaseline}</th>
                      <th>{c.colDelta}</th>
                      <th>{c.colZScore}</th>
                      <th>{c.colStatus}</th>
                      <th>{c.colDate}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((cp) => {
                      const statusText = cp.disruption
                        ? cp.disruptionDirection === 'drop'
                          ? c.statusDisruptedDrop
                          : c.statusDisruptedSurge
                        : c.statusNormal;
                      const statusColor = cp.disruption
                        ? cp.disruptionDirection === 'drop'
                          ? '#f87171'
                          : '#fbbf24'
                        : '#94a3b8';
                      return (
                        <tr key={cp.portid} data-chokepoint={cp.slug} data-disrupted={cp.disruption ? 'true' : 'false'}>
                          <td>{cp.name}</td>
                          <td className="st-num">{cp.avg7d === null ? '—' : cp.avg7d.toFixed(1)}</td>
                          <td className="st-num">{cp.baseline1yAvg === null ? '—' : cp.baseline1yAvg.toFixed(1)}</td>
                          <td className="st-num">
                            {cp.pctVsBaseline === null
                              ? '—'
                              : `${cp.pctVsBaseline > 0 ? '+' : ''}${cp.pctVsBaseline.toFixed(1)}%`}
                          </td>
                          <td className="st-num">{cp.zScore === null ? '—' : cp.zScore.toFixed(2)}</td>
                          <td style={{ color: statusColor, fontWeight: cp.disruption ? 700 : 400 }}>{statusText}</td>
                          <td className="st-num">{cp.latestDate ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="st-muted st-note">
              <a href={payload.source_url} target="_blank" rel="noreferrer" style={{ color: '#9CD8F0' }}>
                {c.sourceNote}
              </a>
              {payload.fetched_at ? ` · ${payload.fetched_at.slice(0, 10)}` : ''}
            </p>
          </>
        )}
      </div>
    </details>
  );
};
