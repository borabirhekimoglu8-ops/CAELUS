/** The counts of the region in view, with their time. */
import { pickLocaleText } from '../../i18n/activeLocale';
import type { StageShips } from '../data/ships';
import { cellsInView, type RegionCounts } from '../region';
import type { Box } from '../region';
import { cellLines } from './cellLines';

export function RegionFacts({ counts, feed, view }: { counts: RegionCounts; feed: Extract<StageShips, { status: 'ok' }>; view: Box }) {
  const { seen, ships, moving, waiting, unknown, newest } = counts;
  return (
    <div data-testid="world-stage-region" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {seen === 'none' ? (
        <span>{pickLocaleText({ tr: 'Bu bölgedeki gemiler: bilinmiyor. Canlı konum henüz yalnız Ege ve Marmara’dan geliyor.', en: 'Ships in this region: unknown. Live positions come only from the Aegean and Marmara so far.' })}</span>
      ) : ships.length === 0 ? (
        <span>{pickLocaleText({ tr: 'Bu bölgede konum bildiren gemi yok: trafik ya da alıcı olmayabilir.', en: 'No ship reports here: there may be no traffic or no receiver.' })}</span>
      ) : (
        <span>
          {pickLocaleText({ tr: `Yürüyen ${moving} · bekleyen ${waiting} · hızı bilinmeyen ${unknown}`, en: `Moving ${moving} · waiting ${waiting} · speed unknown ${unknown}` })}
        </span>
      )}
      {seen === 'part' && <span style={{ color: '#a9bccb' }}>{pickLocaleText({ tr: 'Görünen alanın yalnız bir kısmından konum geliyor.', en: 'Positions come from only part of this view.' })}</span>}
      {newest && <span style={{ color: '#a9bccb' }}>{pickLocaleText({ tr: 'En yeni bildirim', en: 'Newest report' })}: {new Date(newest).toLocaleTimeString()}</span>}
      {feed.coverage === 'world' && cellLines(cellsInView(view, feed.cells)).map((line) => <span key={line}>{line}</span>)}
    </div>
  );
}
