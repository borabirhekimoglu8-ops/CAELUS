import { useEffect, useState } from 'react';
import { pickLocaleText } from '../../i18n/activeLocale';
import { fetchPortSea, seaAreaOf } from '../data/portSea';

const time = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;

/** Waiting ships and the weather window near the port, each with its time, or "unknown". */
export function PortSea({ lat, lon }: { lat: number; lon: number }) {
  const area = seaAreaOf({ lat, lon });
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchPortSea>> | null>(null);
  const id = area?.id;

  useEffect(() => {
    if (!id) return;
    const abort = new AbortController();
    void fetchPortSea(id, abort.signal).then((next) => !abort.signal.aborted && setData(next));
    return () => abort.abort();
  }, [id]);

  const queueTitle = pickLocaleText({ tr: 'Bekleyen gemi', en: 'Ships waiting' });
  const windowTitle = pickLocaleText({ tr: 'Hava penceresi', en: 'Weather window' });
  const unknown = pickLocaleText({ tr: 'bilinmiyor', en: 'unknown' });

  if (!area) {
    return (
      <span data-testid="world-stage-port-sea">
        {queueTitle}: {unknown}. {windowTitle}: {unknown}.
      </span>
    );
  }
  if (!data) return <span data-testid="world-stage-port-sea">{pickLocaleText({ tr: 'Ölçümler okunuyor…', en: 'Reading the measurements…' })}</span>;

  const q = data.queue;
  const w = data.window;
  const state = { open: pickLocaleText({ tr: 'açık', en: 'open' }), closed: pickLocaleText({ tr: 'kapalı', en: 'closed' }), unknown }[w?.stateNow ?? 'unknown'];
  return (
    <div data-testid="world-stage-port-sea" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span>
        {queueTitle} ({area.name}): {q && !q.noCoverage && q.count !== null && q.atUtc ? `${q.count} · AIS (Open Waters) · ${time(q.atUtc)}` : unknown}
      </span>
      <span>
        {windowTitle}: {state}
        {w?.atUtc &&
          w.waveHeightM !== null &&
          w.windKn !== null &&
          ` · ${pickLocaleText({ tr: 'dalga', en: 'waves' })} ${w.waveHeightM} m, ${pickLocaleText({ tr: 'rüzgâr', en: 'wind' })} ${w.windKn} kn · ${pickLocaleText({ tr: 'CAELUS hava tahmini', en: 'CAELUS weather estimate' })}, ${time(w.atUtc)}`}
      </span>
    </div>
  );
}
