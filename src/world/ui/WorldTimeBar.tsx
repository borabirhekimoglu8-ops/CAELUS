/**
 * The time lever of the whole world: sea light, wind and sun move together, as far ahead as the
 * wave forecast reaches. Ships stay at their last reported place, and the bar says so.
 */
import { useEffect, useState } from 'react';
import type { WaveGridFile } from '../../domain/seaLayers/grid';
import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { SeaGrid } from '../data/seaGrid';
import { useWorldTime } from '../time/useWorldTime';
import { worldClock } from '../time/worldTime';
import { TimeLever } from './TimeLever';

/** Playing moves one hour per tick. */
const TICK_MS = 300;

/** Whole hours from the anchor to the last step of the forecast; 0 when it does not reach ahead. */
export function hoursAhead(file: WaveGridFile | null, anchorMs: number): number {
  const last = Math.max(...(file?.steps.map((s) => Date.parse(s.valid_utc)) ?? []));
  return Number.isFinite(last) ? Math.max(0, Math.floor((last - anchorMs) / 3_600_000)) : 0;
}

export function WorldTimeBar({ waves }: { waves: SeaGrid<WaveGridFile> | null }) {
  const time = useWorldTime();
  const [playing, setPlaying] = useState(false);
  const max = hoursAhead(waves?.status === 'ok' ? waves.file : null, time.anchorMs);

  // Leaving stops at now, because a ship's own lever starts there.
  useEffect(() => () => worldClock.goLive(), []);

  useEffect(() => {
    if (!playing) return;
    const tick = setInterval(() => {
      const next = worldClock.get().offsetH + 1;
      if (next <= max) worldClock.setOffsetH(next);
      if (next >= max) setPlaying(false);
    }, TICK_MS);
    return () => clearInterval(tick);
  }, [playing, max]);

  const play = () => {
    if (!playing && time.offsetH >= max) worldClock.setOffsetH(0);
    setPlaying(!playing);
  };
  const move = (raw: number) => {
    setPlaying(false);
    if (raw === 0) worldClock.goLive();
    else worldClock.setOffsetH(raw);
  };
  const at = new Date(time.atMs).toLocaleString(getActiveIntlLocale(), { weekday: 'long', hour: '2-digit', minute: '2-digit' });

  return (
    <div data-testid="world-stage-world-time" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <TimeLever
        offsetH={time.offsetH}
        minOffsetH={0}
        maxOffsetH={max}
        format={(h) => (h === 0 ? pickLocaleText({ tr: 'Şimdi', en: 'Now' }) : `+${h} ${pickLocaleText({ tr: 'sa', en: 'h' })}`)}
        onMove={move}
        ariaLabel={pickLocaleText({ tr: 'Dünyanın zaman kolu', en: 'Time lever of the world' })}
        valueTestId="world-stage-world-time-value"
        sliderTestId="world-stage-world-time-slider"
      />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button type="button" data-testid="world-stage-play" disabled={max === 0} onClick={play} style={{ background: 'transparent', color: 'var(--sea-text)', border: '1px solid var(--sea-live)', borderRadius: 0, padding: '6px 10px', fontSize: 14, cursor: max === 0 ? 'not-allowed' : 'pointer' }}>
          {playing ? pickLocaleText({ tr: 'Durdur', en: 'Stop' }) : pickLocaleText({ tr: 'Oynat', en: 'Play' })}
        </button>
        <span data-testid="world-stage-world-time-note" style={{ color: 'var(--sea-quiet)' }}>
          {max === 0
            ? pickLocaleText({ tr: 'İleri tahmin yok: dalga modeli okunamadı ya da eskidi.', en: 'No forecast: the wave model could not be read or is old.' })
            : time.offsetH > 0
              ? pickLocaleText({ tr: `${at}. Dalga, rüzgâr ve güneş o saatin, gemiler şimdiki yerinde.`, en: `${at}. Waves, wind and sun of that hour; ships where they are now.` })
              : pickLocaleText({ tr: `Önümüzdeki ${max} saati izleyin.`, en: `Watch the next ${max} hours.` })}
        </span>
      </div>
    </div>
  );
}
