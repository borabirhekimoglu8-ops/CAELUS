/**
 * The time lever of one ship (tek dünya Phase 3.3). It tells the stage what to draw; every other
 * layer follows the same world clock.
 */
import { useEffect, useMemo, useState } from 'react';
import { fetchAisVesselTrack, type AisTrackPoint } from '../../contracts/aisHistory';
import type { SeaTwinHorizon } from '../../domain/seaTwin/accuracy';
import { bandRing } from '../../domain/seaTwin/futureView';
import { pickLocaleText } from '../../i18n/activeLocale';
import { fixAt, futureOf, horizonsFor, trackLines, type ShipAccuracy } from '../data/shipTime';
import type { StageShip } from '../data/ships';
import { worldClock } from '../time/worldTime';
import { TimeLever } from './TimeLever';

export interface ShipView {
  /** The hull to draw at the chosen moment; `null` when nothing was recorded then. */
  readonly ship: StageShip | null;
  /** True when the ship is shown where it last was, not where it will be. */
  readonly dim: boolean;
  readonly track: GeoJSON.MultiLineString;
  /** The measured p90 circle of a projected position. */
  readonly mist: GeoJSON.Polygon | null;
}

async function fetchAccuracy(signal: AbortSignal): Promise<ShipAccuracy | null> {
  const r = await fetch('/api/v1/sea-twin/accuracy', { headers: { Accept: 'application/json' }, signal });
  const body = r.ok ? ((await r.json()) as Partial<ShipAccuracy> & { ok?: boolean }) : null;
  return body?.ok === true && Array.isArray(body.buckets) && body.measuredHorizons ? (body as ShipAccuracy) : null;
}

export function ShipTime({ ship, onView }: { ship: StageShip; onView: (view: ShipView | null) => void }) {
  const [points, setPoints] = useState<readonly AisTrackPoint[] | null>(null);
  const [accuracy, setAccuracy] = useState<ShipAccuracy | null>(null);
  const [offsetH, setOffsetH] = useState(0);
  const [unread, setUnread] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    if (/^\d{9}$/.test(ship.mmsi)) {
      fetchAisVesselTrack(ship.mmsi, 192, fetch, abort.signal).then(
        (reply) => setPoints(reply.points),
        () => {
          if (abort.signal.aborted) return;
          setUnread(true);
          setPoints([]);
        }
      );
    } else setPoints([]);
    fetchAccuracy(abort.signal).then(setAccuracy, () => {});
    return () => {
      abort.abort();
      worldClock.goLive();
      onView(null);
    };
  }, [ship.mmsi, onView]);

  const track = useMemo(() => trackLines(points ?? []), [points]);
  const horizons = useMemo(() => (accuracy ? horizonsFor(ship, accuracy) : []), [ship, accuracy]);
  const oldest = points?.reduce((ms, p) => Math.min(ms, Date.parse(p.observedUtc)), Infinity);
  const min = oldest !== undefined && Number.isFinite(oldest) ? -Math.floor((worldClock.now() - oldest) / 3_600_000) : 0;
  const max = horizons.length ? horizons[horizons.length - 1]! : 0;

  const atMs = worldClock.now() + offsetH * 3_600_000;
  const past = offsetH < 0 ? fixAt(points ?? [], atMs) : null;
  const future = offsetH > 0 && accuracy ? futureOf(ship, offsetH as SeaTwinHorizon, accuracy, worldClock.now()) : null;

  useEffect(() => {
    if (offsetH === 0) onView(null);
    else if (offsetH < 0) {
      onView({ ship: past ? { ...ship, lat: past.lat, lon: past.lon, headingDeg: past.cogDeg, sogKn: past.sogKn } : null, dim: false, track, mist: null });
    } else if (future?.kind === 'projected') {
      onView({ ship: { ...ship, lat: future.lat, lon: future.lon }, dim: false, track, mist: { type: 'Polygon', coordinates: [bandRing(future.lat, future.lon, future.band.p90Nm)] } });
    } else onView({ ship, dim: true, track, mist: null });
    // The recorded fix and the projection follow from these.
  }, [offsetH, points, accuracy, ship, onView]);

  const move = (raw: number) => {
    const next = raw > 0 ? horizons.reduce<number>((best, h) => (Math.abs(h - raw) < Math.abs(best - raw) ? h : best), 0) : raw;
    worldClock.setOffsetH(next);
    setOffsetH(next);
  };

  const reasons = {
    outside_areas: pickLocaleText({ tr: 'bu denizde tahmin hatası ölçülmedi', en: 'no forecast error is measured in these waters' }),
    not_measured: pickLocaleText({ tr: 'bu süre için hata henüz ölçülmedi', en: 'the error for this horizon is not measured yet' }),
    fix_too_old: pickLocaleText({ tr: 'son konum tahmin için çok eski', en: 'the last position is too old to project' }),
  };
  const note =
    offsetH < 0
      ? past
        ? `${pickLocaleText({ tr: 'Kayıtlı konum', en: 'Recorded position' })}: ${new Date(past.observedUtc).toLocaleString()}`
        : pickLocaleText({ tr: 'Bu saat için kayıtlı konum yok.', en: 'No position was recorded at this time.' })
      : future?.kind === 'projected'
        ? pickLocaleText({ tr: `Tahmin. Halka ölçülmüş hatadır: 10’da 9 gemi ${future.band.p90Nm.toFixed(1)} mil içinde kaldı (${future.band.n} ölçüm).`, en: `Estimate. The ring is the measured error: 9 in 10 ships stayed within ${future.band.p90Nm.toFixed(1)} nm (${future.band.n} samples).` })
        : future
          ? `${pickLocaleText({ tr: 'Son konumunda gösteriliyor', en: 'Shown at its last position' })}: ${reasons[future.reason]}.`
          : points === null
            ? pickLocaleText({ tr: 'Geçmiş alınıyor…', en: 'Loading history…' })
            : max === 0
              ? pickLocaleText({ tr: 'İleri tahmin yok: burada hata ölçülmedi.', en: 'No forecast: no error is measured here.' })
              : null;

  return (
    <div data-testid="world-stage-ship-time">
      <TimeLever
        offsetH={offsetH}
        minOffsetH={min}
        maxOffsetH={max}
        format={(h) => (h === 0 ? pickLocaleText({ tr: 'Şimdi', en: 'Now' }) : `${h > 0 ? '+' : ''}${h} ${pickLocaleText({ tr: 'sa', en: 'h' })}`)}
        onMove={move}
        ariaLabel={pickLocaleText({ tr: 'Zaman kolu', en: 'Time lever' })}
        valueTestId="world-stage-time-value"
        sliderTestId="world-stage-time"
      />
      {note && <p data-testid="world-stage-time-note" style={{ margin: 0, color: 'var(--sea-quiet)' }}>{note}</p>}
      {unread && (
        <p data-testid="world-stage-history-unread" style={{ margin: 0, color: 'var(--sea-quiet)' }}>
          {pickLocaleText({ tr: 'Geçmiş konumlar okunamadı: bilinmiyor.', en: 'Past positions could not be read: unknown.' })}
        </p>
      )}
    </div>
  );
}
