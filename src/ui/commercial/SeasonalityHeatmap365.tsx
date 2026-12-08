import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  Segmented,
  SliderField,
  fmtInt,
  fmtNum,
  fmtPct,
} from '../primitives';
import { computeSeasonHeatmap, type DayCell, type MonthSummary } from '../../engines/financeCrewSeason/heatmap';
import {
  WEEKDAY_NAMES_TR,
  fmtDayTr,
  localDayNumber,
  parseIsoDay,
  toDayNumber,
} from '../../engines/financeCrewSeason/dateUtil';
import { dayEvidence, monthEvidence, totalExtraEvidence, SEASON_MULTIPLIER_SUMMARY_TR } from '../../engines/financeCrewSeason/evidence';
import { RELIGIOUS_TABLE_YEARS } from '../../engines/financeCrewSeason/holidays';
import { useI18n } from '../../i18n';

type StartMode = 'rolling' | '2026' | '2027';
const SOURCE_TR = 'CAELUS sezon eğrisi + resmî tatil takvimi (TR / GR / AB)';
const MONTH_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

const PITCH = 8;
const CELL = 7;
const LEFT = 24;
const TOP = 14;

function cellFill(c: DayCell): { fill: string; opacity: number } {
  if (c.extraTrips === 2) return { fill: 'var(--cx-risk)', opacity: 0.95 };
  if (c.extraTrips === 1) return { fill: 'var(--cx-warn)', opacity: 0.95 };
  return { fill: 'var(--cx-info)', opacity: 0.1 + 0.6 * Math.min(1, c.occupancyPct / 100) };
}

export const SeasonalityHeatmap365: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const [mode, setMode] = useState<StartMode>('rolling');
  const [base, setBase] = useState<number>(Math.round(ctx.params.expectedLoadFactorPct));
  const [threshold, setThreshold] = useState<number>(85);
  const [selIdx, setSelIdx] = useState<number | null>(null);

  const startDayNumber =
    mode === 'rolling' ? localDayNumber(now) : toDayNumber(mode === '2026' ? 2026 : 2027, 1, 1);
  const res = useMemo(
    () => computeSeasonHeatmap({ startDayNumber, baseLoadFactorPct: base, thresholdPct: threshold }),
    [startDayNumber, base, threshold]
  );
  const prov = modelProvenance(SOURCE_TR, now, 65);
  const sel = res.cells[Math.min(selIdx ?? res.peak.index, res.cells.length - 1)];
  const top = useMemo(
    () => [...res.cells].filter((c) => c.extraTrips > 0).sort((a, b) => b.demandPct - a.demandPct).slice(0, 5),
    [res]
  );
  const W = LEFT + res.gridColumns * PITCH + 4;
  const H = TOP + 7 * PITCH + 2;
  const monthStarts = res.cells.filter((c) => c.iso.endsWith('-01') || c.index === 0);
  const lastIso = res.cells[res.cells.length - 1].iso;
  const moveSel = (d: number): void =>
    setSelIdx(Math.max(0, Math.min(res.cells.length - 1, sel.index + d)));

  return (
    <ScreenRoot testId="screen-heatmap">
      <Section
        title={t('ui.seasonality365Title')}
        subtitle={`${fmtDayTr(startDayNumber)} – ${fmtDayTr(startDayNumber + 364)} · Türkiye, Yunanistan ve AB tatilleri + hafta sonları`}
      >
        <Segmented<StartMode>
          label="Dönem"
          value={mode}
          options={[
            { value: 'rolling', labelTr: 'Bugünden 365 gün' },
            { value: '2026', labelTr: '2026 yılı' },
            { value: '2027', labelTr: '2027 yılı' },
          ]}
          onChange={(v) => {
            setMode(v);
            setSelIdx(null);
          }}
        />
        <SliderField
          label="Beklenen ortalama doluluk"
          value={base}
          min={30}
          max={100}
          unit="%"
          onChange={setBase}
        />
        <SliderField
          label="Ek sefer eşiği (talep ≥ eşik → +1 sefer)"
          value={threshold}
          min={60}
          max={120}
          unit="%"
          onChange={setThreshold}
        />
        <div aria-live="polite" data-testid="heat-result">
          <Kpis
            testId="heat-kpis"
            items={[
              { labelTr: 'Önerilen ek sefer', value: fmtInt(res.totalExtraTrips), sub: 'yıl toplamı' },
              { labelTr: 'Eşiği aşan gün', value: `${fmtInt(res.daysAboveThreshold)} / ${res.cells.length}` },
              { labelTr: 'Zirve talep', value: fmtPct(res.peak.demandPct, 0), sub: fmtDayTr(res.peak.dayNumber) },
              { labelTr: 'Ort. doluluk', value: fmtPct(res.cells.reduce((a, c) => a + c.occupancyPct, 0) / res.cells.length, 1) },
            ]}
          />
        </div>
        <FreshnessBadge provenance={prov} evidence={totalExtraEvidence(res)} />
      </Section>

      <Section title={t('ui.heatmapTitle')} subtitle="Sütun = hafta, satır = gün. Koyu mavi: yüksek doluluk · Sarı: +1 sefer · Kırmızı: +2 sefer · Altın çerçeve: tatil içeren gün">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          role="img"
          data-testid="heat-grid"
          aria-label={`365 günlük doluluk ızgarası, ${res.gridColumns} hafta × 7 gün. Toplam ${res.totalExtraTrips} ek sefer önerisi; zirve ${res.peak.iso}.`}
          style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
        >
          {[0, 2, 4, 6].map((r) => (
            <text key={r} x={0} y={TOP + r * PITCH + 6} fontSize="6.5" fill="var(--cx-text-3)">
              {['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'][r]}
            </text>
          ))}
          {monthStarts.map((c) => {
            const m = Number(c.iso.slice(5, 7)) - 1;
            return (
              <text key={c.iso} x={LEFT + c.col * PITCH} y={9} fontSize="7" fill="var(--cx-text-2)">
                {MONTH_SHORT[m]}
              </text>
            );
          })}
          {res.cells.map((c) => {
            const f = cellFill(c);
            const isSel = c.index === sel.index;
            return (
              <rect
                key={c.index}
                data-day={c.iso}
                x={LEFT + c.col * PITCH}
                y={TOP + c.row * PITCH}
                width={CELL}
                height={CELL}
                rx={1}
                fill={f.fill}
                opacity={f.opacity}
                stroke={isSel ? 'var(--cx-text)' : c.holidays.length > 0 ? 'var(--cx-brass)' : 'none'}
                strokeWidth={isSel ? 1.2 : 0.8}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelIdx(c.index)}
              >
                <title>{`${c.iso} · talep ${fmtNum(c.demandPct, 0)}%`}</title>
              </rect>
            );
          })}
        </svg>
        <Note>{t('ui.tapHeatmapDayHint')}</Note>
      </Section>

      <Section title={t('ui.dayDetailTitle')} subtitle="Seçili günün talep hesabı ve ek sefer önerisi">
        <div className="cx-row">
          <button type="button" className="cx-btn" aria-label={t('ui.prevDayAria')} onClick={() => moveSel(-1)}>
            ‹
          </button>
          <input
            type="date"
            aria-label={t('ui.selectDayAria')}
            value={sel.iso}
            min={res.cells[0].iso}
            max={lastIso}
            onChange={(e) => {
              const n = parseIsoDay(e.target.value);
              if (n !== null && n >= startDayNumber && n < startDayNumber + 365) setSelIdx(n - startDayNumber);
            }}
            style={{ maxWidth: 160 }}
          />
          <button type="button" className="cx-btn" aria-label={t('ui.nextDayAria')} onClick={() => moveSel(1)}>
            ›
          </button>
          <button type="button" className="cx-btn" onClick={() => setSelIdx(res.peak.index)}>
            {t('ui.peakDayTag')}
          </button>
        </div>
        <div aria-live="polite" data-testid="heat-day" className="cx-stack-sm">
          <strong>
            {fmtDayTr(sel.dayNumber)} {WEEKDAY_NAMES_TR[sel.weekdayMon0]}
          </strong>
          <div className="cx-num">
            {t('ui.demandLabel')} {fmtPct(sel.demandPct, 0)} {t('ui.estOccupancyDot')} {fmtPct(sel.occupancyPct, 0)}
          </div>
          <div>
            {sel.extraTrips === 0 ? (
              <Pill tone="ok">{t('ui.noExtraSailingNeeded')}</Pill>
            ) : (
              <Pill tone={sel.extraTrips === 2 ? 'risk' : 'warn'}>+{sel.extraTrips} {t('ui.extraSailingSuggested')}</Pill>
            )}
          </div>
          {sel.holidays.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: 16 }}>
              {sel.holidays.map((h) => (
                <li key={h.id} className="cx-note">
                  {h.nameTr}
                  {h.estimated ? ' (tahmini tarih)' : ''}
                </li>
              ))}
            </ul>
          ) : (
            <Note>{t('ui.noPublicHoliday')}{sel.weekendMultiplier > 1 ? ' · hafta sonu' : ''}.</Note>
          )}
        </div>
        <FreshnessBadge provenance={prov} evidence={dayEvidence(sel, res)} />
      </Section>

      <Section title={t('ui.busiestDaysTitle')} subtitle="Ek sefer önerilen ilk 5 gün">
        {top.length === 0 ? (
          <Note>{t('ui.noDaysAboveThreshold')}</Note>
        ) : (
          <DataTable<DayCell>
            testId="heat-top"
            caption="En yoğun günler"
            rows={top}
            rowKey={(c) => c.iso}
            rowProvenance={() => prov}
            rowEvidence={(c) => dayEvidence(c, res)}
            columns={[
              { key: 'd', headerTr: 'Gün', widthPct: 34, render: (c) => `${fmtDayTr(c.dayNumber)} ${WEEKDAY_NAMES_TR[c.weekdayMon0].slice(0, 3)}` },
              { key: 't', headerTr: 'Talep', numeric: true, widthPct: 22, render: (c) => fmtPct(c.demandPct, 0) },
              { key: 'e', headerTr: 'Ek sefer', numeric: true, widthPct: 22, render: (c) => `+${c.extraTrips}` },
              {
                key: 's',
                headerTr: 'Seç',
                widthPct: 22,
                render: (c) => (
                  <button type="button" className="cx-linkbtn" onClick={() => setSelIdx(c.index)}>
                    {t('ui.showActionBtn')}
                  </button>
                ),
              },
            ]}
          />
        )}
      </Section>

      <Section title={t('ui.monthlySummaryTitle')} subtitle="Ortalama doluluk, önerilen ek sefer ve tatil içeren gün sayısı">
        <DataTable<MonthSummary>
          testId="heat-months"
          caption="Aylık özet"
          rows={res.months}
          rowKey={(m) => m.key}
          rowProvenance={() => prov}
          rowEvidence={(m) => monthEvidence(m)}
          columns={[
            { key: 'm', headerTr: 'Ay', widthPct: 34, render: (m) => m.labelTr },
            { key: 'o', headerTr: 'Ort. doluluk', numeric: true, widthPct: 26, render: (m) => fmtPct(m.avgOccupancyPct, 1) },
            { key: 'e', headerTr: 'Ek sefer', numeric: true, widthPct: 20, render: (m) => fmtInt(m.extraTrips) },
            { key: 'h', headerTr: 'Tatil günü', numeric: true, widthPct: 20, render: (m) => fmtInt(m.holidayDays) },
          ]}
        />
      </Section>

      <Section title={t('ui.multipliersScopeTitle')}>
        <ul style={{ margin: 0, paddingLeft: 16 }}>
          {SEASON_MULTIPLIER_SUMMARY_TR.map((x) => (
            <li key={x.labelTr} className="cx-note cx-num">
              {x.labelTr}: ×{x.value}
            </li>
          ))}
        </ul>
        <Note>
          {t('ui.multipliersFootnoteOpen')}{' '}
          {RELIGIOUS_TABLE_YEARS.join(', ')}{t('ui.multipliersFootnoteClose')}
        </Note>
      </Section>
    </ScreenRoot>
  );
};
