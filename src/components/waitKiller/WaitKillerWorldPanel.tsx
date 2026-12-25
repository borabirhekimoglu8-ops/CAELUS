/**
 * Compact World-Stage Wait Killer panel (`Phase 7.1` on `#/world`).
 *
 * Fetches `/api/v1/sea-twin/queue` and shows the honest queue-only / gate status for the nearest
 * or selected Sea Twin approach area without ever lowering the `>= 2` areas accuracy gate, and
 * links directly to the full `#/wait-killer` workspace & company savings ledger.
 */
import { useEffect, useMemo, useState } from 'react';
import { SEA_TWIN_AREAS, isInBox, type SeaTwinAreaId } from '../../domain/seaTwin/areas';
import type { QueueSummary } from '../../domain/seaTwin/queue';
import { evaluateGate, GATE_MIN_AREAS } from '../../domain/waitKiller/gate';
import type { CaelusLocale } from '../../i18n';
import { useK7DomainCopy } from '../../i18n/extra/k7/loader';
import type { WaitKillerWorldPanelCopy } from '../../i18n/extra/k7/types';

export const WAIT_KILLER_WORLD_PANEL_COPY: Readonly<Record<CaelusLocale, WaitKillerWorldPanelCopy>> = {
  tr: {
    areaLabel: 'Yaklaşma kuyruğu bölgesi',
    checkingGate: 'Kuyruk kapısı okunuyor…',
    gateOpenLine: (ships) => `Kuyruk kapısı açık (${ships} bekleyen gemi). Tam sözleşme ve güvenlik kontrolü için açın.`,
    gateClosedLine: (ships, minAreas) =>
      `Hız tavsiyesi kapalı (kuyruk: ${ships !== null ? `${ships} gemi` : 'bilinmiyor'} · doğruluk kapısı en az ${minAreas} bölgede kanıt bekliyor).`,
    openWorkspaceBtn: 'Bekleme Katili ve tasarruf defterini aç',
  },
  en: {
    areaLabel: 'Approach queue area',
    checkingGate: 'Checking queue accuracy gate…',
    gateOpenLine: (ships) => `Queue accuracy gate open (${ships} ships waiting). Open for contract and safety check.`,
    gateClosedLine: (ships, minAreas) =>
      `Speed advice closed (queue: ${ships !== null ? `${ships} ships` : 'unknown'} · accuracy gate requires >= ${minAreas} proven areas).`,
    openWorkspaceBtn: 'Open Wait Killer and savings ledger',
  },
  el: {
    areaLabel: 'Περιοχή ουράς προσέγγισης',
    checkingGate: 'Έλεγχος πύλης ακρίβειας ουράς…',
    gateOpenLine: (ships) => `Η πύλη ακρίβειας ουράς είναι ανοιχτή (${ships} πλοία σε αναμονή). Ανοίξτε για έλεγχο σύμβασης και ασφάλειας.`,
    gateClosedLine: (ships, minAreas) =>
      `Η συμβουλή ταχύτητας είναι κλειστή (ουρά: ${ships !== null ? `${ships} πλοία` : 'άγνωστο'} · η πύλη απαιτεί >= ${minAreas} αποδεδειγμένες περιοχές).`,
    openWorkspaceBtn: 'Άνοιγμα Μείωσης Αναμονής και καθολικού',
  },
  fr: {
    areaLabel: 'Zone de file d’approche',
    checkingGate: 'Vérification de la porte de précision de file…',
    gateOpenLine: (ships) => `Porte de précision de file ouverte (${ships} navires en attente). Ouvrir pour le contrôle contrat et sécurité.`,
    gateClosedLine: (ships, minAreas) =>
      `Conseil de vitesse fermé (file : ${ships !== null ? `${ships} navires` : 'inconnue'} · la porte exige >= ${minAreas} zones prouvées).`,
    openWorkspaceBtn: 'Ouvrir Réducteur d’attente et registre',
  },
};

function inferArea(lat?: number | null, lon?: number | null): SeaTwinAreaId {
  if (typeof lat === 'number' && typeof lon === 'number') {
    const insideObserve = SEA_TWIN_AREAS.find((a) => isInBox(lat, lon, a.observeBox));
    if (insideObserve) return insideObserve.id;
  }
  return 'gibraltar';
}

export function WaitKillerWorldPanel({
  shipName,
  imo,
  sogKn,
  lat,
  lon,
}: {
  readonly shipName?: string | null;
  readonly imo?: string | null;
  readonly sogKn?: number | null;
  readonly lat?: number | null;
  readonly lon?: number | null;
}) {
  const copy = useK7DomainCopy('waitKillerWorldPanel', WAIT_KILLER_WORLD_PANEL_COPY);
  const [area, setArea] = useState<SeaTwinAreaId>(() => inferArea(lat, lon));
  const [queue, setQueue] = useState<QueueSummary | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/v1/sea-twin/queue', { headers: { Accept: 'application/json' } })
      .then(async (r) => (r.ok ? ((await r.json()) as QueueSummary & { ok?: boolean }) : null))
      .then((data) => {
        if (!alive) return;
        if (data && Array.isArray(data.areas)) setQueue(data);
        setLoaded(true);
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const gate = useMemo(() => evaluateGate(queue, area, Date.now()), [queue, area]);
  const params = new URLSearchParams({ area });
  if (shipName) params.set('ship', shipName);
  if (imo && /^\d{7}$/.test(imo)) params.set('imo', imo);
  if (typeof sogKn === 'number' && Number.isFinite(sogKn) && sogKn > 0) params.set('speed', sogKn.toFixed(1));

  return (
    <div data-testid="world-wait-killer-panel" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '6px 0' }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14 }}>
        <span>{copy.areaLabel}</span>
        <select
          value={area}
          onChange={(e) => setArea(e.target.value as SeaTwinAreaId)}
          data-testid="world-wait-killer-area"
          style={{ minHeight: 44 }}
        >
          {SEA_TWIN_AREAS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>

      <p style={{ margin: 0, fontSize: 14 }} data-testid="world-wait-killer-status">
        {!loaded
          ? copy.checkingGate
          : gate.open
            ? copy.gateOpenLine(gate.queueNow?.ships ?? 0)
            : copy.gateClosedLine(gate.queueNow ? gate.queueNow.ships : null, GATE_MIN_AREAS)}
      </p>

      <a
        href={`#/wait-killer?${params.toString()}`}
        data-testid="world-open-wait-killer"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          alignSelf: 'flex-start',
          minHeight: 44,
          padding: '0 14px',
          border: '1px solid var(--sea-live)',
          color: 'var(--sea-text)',
          textDecoration: 'none',
          fontSize: 14,
        }}
      >
        {copy.openWorkspaceBtn}
      </a>
    </div>
  );
}
