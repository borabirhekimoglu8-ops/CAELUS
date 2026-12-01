import React, { useMemo } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence, Provenance } from '../../platform/types';
import { AEGEAN_COMPETITORS_2026, getCompetitorsForRoute } from '../../commercial/portAgentsAndCompetitors';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  fmtNum,
} from '../../ui/primitives';
import {
  GOLDEN_REFERENCE_SOURCE_TR,
  GOLDEN_SHARE_THRESHOLD,
  SCORE_WEIGHTS,
  bandRangeTr,
  computeGoldenSlots,
  type BandRow,
  type CompetitorInput,
  type GoldenSlotResult,
  type MatchLevel,
} from '../../engines/commercial/goldenSlots';
import { commercialBaseFrom } from './shared';

const LEVEL_TEXT: Record<MatchLevel, string> = {
  exact: 'Aynı hat için rakip tarifesi bulundu.',
  near: 'Hattın bir ucuyla eşleşen rakipler kullanıldı.',
  fallback: 'Bu hat için rakip kaydı yok; genel Ege rakipleri referans alındı.',
  none: 'Rakip kaydı yok; matris yalnızca talep modeline dayanır.',
};

export function resolveCompetitors(origin?: string, dest?: string): { competitors: CompetitorInput[]; level: MatchLevel } {
  if (!origin || !dest) return { competitors: [], level: 'none' };
  const found = getCompetitorsForRoute(origin, dest);
  const exact = found.some(
    (c) =>
      (c.originUnlocode === origin && c.destUnlocode === dest) ||
      (c.originUnlocode === dest && c.destUnlocode === origin)
  );
  const near = found.some((c) => c.originUnlocode === origin || c.destUnlocode === dest || c.originUnlocode === dest || c.destUnlocode === origin);
  const level: MatchLevel = exact ? 'exact' : near ? 'near' : 'fallback';
  const seen = new Set<string>();
  const uniq: CompetitorInput[] = [];
  for (const c of [...found].sort((a, b) => b.weeklyFrequency - a.weeklyFrequency)) {
    if (seen.has(c.operatorName)) continue;
    seen.add(c.operatorName);
    uniq.push({
      operatorName: c.operatorName,
      oneWayAdultEur: c.oneWayAdultEur,
      weeklyFrequency: c.weeklyFrequency,
      durationMinutes: c.durationMinutes,
    });
    if (uniq.length === 3) break;
  }
  return { competitors: uniq, level };
}

function bandEvidence(row: BandRow, res: GoldenSlotResult): CalcEvidence {
  const names = res.competitors.filter((_, i) => row.cells[i]?.present).map((c) => c.operatorName);
  return {
    titleTr: `${bandRangeTr(row.band)} — slot puanı`,
    formulaTr: `Puan = 100 × (${SCORE_WEIGHTS.demand} × Talep endeksi + ${SCORE_WEIGHTS.openness} × (1 − Rakip baskısı) + ${SCORE_WEIGHTS.price} × Fiyat avantajı)`,
    inputs: [
      { labelTr: 'Talep payı', value: Math.round(row.band.demandShare * 100), unit: '%' },
      { labelTr: 'Talep endeksi', value: Number(row.demandIndex.toFixed(2)) },
      { labelTr: 'Rakip baskısı', value: Number(row.pressure.toFixed(2)) },
      { labelTr: 'Fiyat avantajı', value: Number(row.priceEdge.toFixed(2)) },
      { labelTr: 'Bu pencerede olası rakip', value: names.length ? names.join(', ') : 'Yok' },
    ],
    steps: [
      { labelTr: 'Altın eşiği', expression: `talep payı ≥ %${Math.round(GOLDEN_SHARE_THRESHOLD * 100)}`, value: row.golden ? 'Altın pencere' : 'Altın değil' },
    ],
    resultLabelTr: 'Slot puanı',
    resultValue: `${row.score}/100`,
    basisTr: GOLDEN_REFERENCE_SOURCE_TR,
  };
}

export const GoldenSlotScreen: React.FC = () => {
  const ctx = useCaelus();
  const base = commercialBaseFrom(ctx);
  const origin = ctx.originPort?.unlocode;
  const dest = ctx.destinationPort?.unlocode;
  const { competitors, level } = useMemo(() => resolveCompetitors(origin, dest), [origin, dest]);
  const res = useMemo(
    () => computeGoldenSlots({ ourFareEur: base.fareEur, competitors, matchLevel: level }),
    [base.fareEur, competitors, level]
  );

  // Rakip tarifesi tablosunun tarihi kaydı: yerleşik referans tablo → "model", düşük güven.
  const prov: Provenance = {
    kind: 'model',
    sourceTr: GOLDEN_REFERENCE_SOURCE_TR,
    asOfIso: '2026-11-01T00:00:00Z',
    reliability: Math.min(65, res.reliability),
  };
  const hasData = AEGEAN_COMPETITORS_2026.length > 0 && competitors.length > 0;
  const top = res.recommendations.slice(0, 3);

  return (
    <ScreenRoot testId="screen-goldenslot">
      <Section
        title="Altın slot matrisi"
        subtitle={`${ctx.originPort?.name ?? 'Çıkış'} → ${ctx.destinationPort?.name ?? 'Varış'} · bilet ${fmtNum(base.fareEur, 0)} €`}
      >
        <div className="cm-alert warn" role="note">
          <strong>Düşük güven:</strong> Rakiplerin kalkış saatleri elimizde yok. Matris, haftalık sefer sayısına dayalı bir referans
          modeldir. {LEVEL_TEXT[level]}
        </div>
        <Kpis
          testId="golden-kpis"
          items={[
            { labelTr: 'Altın pencere', value: String(res.goldenCount), sub: `Talep payı ≥ %${Math.round(GOLDEN_SHARE_THRESHOLD * 100)}` },
            { labelTr: 'Rakipsiz altın', value: String(res.freeGoldenCount), sub: 'Modele göre boş' },
          ]}
        />
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: 'Matris nasıl üretildi?',
            formulaTr:
              'Rakip, günlük sefer sayısı (haftalık ÷ 7, yukarı yuvarlanır) kadar pencereyi en yoğun pencereden başlayarak doldurur',
            inputs: [
              { labelTr: 'Eşleşme', value: LEVEL_TEXT[level] },
              { labelTr: 'Rakip sayısı', value: competitors.length },
              { labelTr: 'Güven (model)', value: res.reliability, unit: '/100' },
            ],
            resultLabelTr: 'Referans model güveni',
            resultValue: `${res.reliability}/100`,
            basisTr: GOLDEN_REFERENCE_SOURCE_TR,
          }}
        />
      </Section>

      <Section title="Saat dilimi × rakip" subtitle="Altın: talebi yüksek pencere. Dolu: modele göre rakip kalkışı olası.">
        <div data-testid="golden-matrix">
          <DataTable
            rows={res.bands}
            rowKey={(b) => b.band.id}
            rowProvenance={() => prov}
            rowEvidence={(b) => bandEvidence(b, res)}
            columns={[
              {
                key: 't',
                headerTr: 'Saat dilimi',
                widthPct: hasData ? 30 : 60,
                render: (b) => (
                  <>
                    {b.golden ? <strong>★ Altın · </strong> : null}
                    {bandRangeTr(b.band)}
                    <span className="cm-sub-line">{b.band.labelTr} · talep %{Math.round(b.band.demandShare * 100)}</span>
                  </>
                ),
              },
              ...competitors.map((c, i) => ({
                key: `c${i}`,
                headerTr: `R${i + 1}`,
                widthPct: 16,
                render: (b: BandRow) =>
                  b.cells[i]?.present ? (
                    <span className="cm-cell-present">● Dolu</span>
                  ) : (
                    <span className="cm-cell-free">○ Boş</span>
                  ),
              })),
              {
                key: 's',
                headerTr: 'Puan',
                numeric: true,
                widthPct: 16,
                render: (b: BandRow) => `${b.score}`,
              },
            ]}
          />
        </div>
        {competitors.length > 0 ? (
          <Note>
            {competitors.map((c, i) => `R${i + 1}: ${c.operatorName} (haftada ${c.weeklyFrequency} sefer, ${c.oneWayAdultEur} €)`).join(' · ')}
          </Note>
        ) : (
          <Note>Bu hat için rakip kaydı yok; tüm pencereler rakipsiz kabul edildi ve güven düşüktür.</Note>
        )}
      </Section>

      <Section title="Öneri" subtitle="Altın pencereler, rakipsiz olanlar önce.">
        <ol style={{ margin: 0, paddingLeft: 18 }} data-testid="golden-recommendations">
          {top.map((r) => (
            <li key={r.band.band.id} style={{ overflowWrap: 'anywhere', marginBottom: 4 }}>
              <strong>{bandRangeTr(r.band.band)}</strong> <Pill tone={r.band.free ? 'ok' : 'warn'}>{r.band.free ? 'Rakipsiz' : 'Rakipli'}</Pill>
              <span className="cm-sub-line">{r.reasonsTr.join(' ')}</span>
            </li>
          ))}
        </ol>
      </Section>
    </ScreenRoot>
  );
};
