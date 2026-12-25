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
import { pickLocaleText } from '../../i18n/activeLocale';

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
        <span>{pickLocaleText({ tr: 'Yaklaşma kuyruğu bölgesi', en: 'Approach queue area' })}</span>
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
          ? pickLocaleText({ tr: 'Kuyruk kapısı okunuyor…', en: 'Checking queue accuracy gate…' })
          : gate.open
            ? pickLocaleText({
                tr: `Kuyruk kapısı açık (${gate.queueNow?.ships ?? 0} bekleyen gemi). Tam sözleşme ve güvenlik kontrolü için açın.`,
                en: `Queue accuracy gate open (${gate.queueNow?.ships ?? 0} ships waiting). Open for contract and safety check.`,
              })
            : pickLocaleText({
                tr: `Hız tavsiyesi kapalı (kuyruk: ${gate.queueNow ? `${gate.queueNow.ships} gemi` : 'bilinmiyor'} · doğruluk kapısı en az ${GATE_MIN_AREAS} bölgede kanıt bekliyor).`,
                en: `Speed advice closed (queue: ${gate.queueNow ? `${gate.queueNow.ships} ships` : 'unknown'} · accuracy gate requires >= ${GATE_MIN_AREAS} proven areas).`,
              })}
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
        {pickLocaleText({
          tr: 'Bekleme Katili ve tasarruf defterini aç',
          en: 'Open Wait Killer and savings ledger',
        })}
      </a>
    </div>
  );
}
