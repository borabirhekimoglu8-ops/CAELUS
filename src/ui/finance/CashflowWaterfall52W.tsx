import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ScreenRoot,
  Section,
  SelectField,
  Segmented,
  SliderField,
  fmtEur,
  fmtInt,
  fmtSignedEur,
} from '../primitives';
import { compareOtaTerms, termsWithOta, type CashflowResult, type WeekRow } from '../../engines/financeCrewSeason/cashflow';
import { buildCashflowInputs } from '../../engines/financeCrewSeason/cashflowInputs';
import {
  bridgeEvidence,
  channelEvidence,
  comparisonEvidence,
  crunchCountEvidence,
  minCashEvidence,
  peakFundingEvidence,
  weekEvidence,
  collectionTotalEvidence,
} from '../../engines/financeCrewSeason/evidence';
import { fmtIsoTr } from '../../engines/financeCrewSeason/dateUtil';
import { useI18n } from '../../i18n';

const SOURCE_TR = 'CAELUS 52 haftalık nakit modeli';

/** SVG şelale: her hafta önceki kümülatiften yeni kümülatife yüzen çubuk + kümülatif çizgi + tampon çizgisi. */
export function CashWaterfallChart({ r }: { r: CashflowResult }) {
  const { t } = useI18n();
  const W = 520;
  const H = 220;
  const padL = 46;
  const padR = 8;
  const padT = 10;
  const padB = 26;
  const buf = r.inputs.bufferEur;
  const opening = r.inputs.openingCashEur;
  const vals: number[] = [0, buf, opening];
  let prev = opening;
  for (const w of r.weeks) {
    vals.push(w.cumulativeEur, prev);
    prev = w.cumulativeEur;
  }
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = Math.max(1, hi - lo);
  const y = (v: number): number => padT + ((hi - v) / span) * (H - padT - padB);
  const slot = (W - padL - padR) / r.weeks.length;
  const bw = Math.max(2, slot * 0.72);
  const xOf = (i: number): number => padL + slot * i + (slot - bw) / 2;
  let p = opening;
  const bars = r.weeks.map((w) => {
    const from = p;
    p = w.cumulativeEur;
    return { w, top: y(Math.max(from, w.cumulativeEur)), bottom: y(Math.min(from, w.cumulativeEur)) };
  });
  const line = r.weeks.map((w, i) => `${(xOf(i) + bw / 2).toFixed(1)},${y(w.cumulativeEur).toFixed(1)}`).join(' ');
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      role="img"
      data-testid="cash-chart"
      aria-label={`52 haftalık nakit şelalesi. En düşük nakit ${fmtSignedEur(r.minCashEur)} (hafta ${r.minCashWeekIndex + 1}); kapanış ${fmtSignedEur(r.closingCashEur)}; sıkışık hafta ${r.crunchWeeks.length}.`}
      style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
    >
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={padL} x2={W - padR} y1={y(tick)} y2={y(tick)} stroke="var(--cx-line)" />
          <text x={padL - 4} y={y(tick) + 3} textAnchor="end" fontSize="9" fill="var(--cx-text-3)">
            {fmtInt(tick / 1000)} {t('ui.unitThousandEur')}
          </text>
        </g>
      ))}
      <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke="var(--cx-line-strong)" />
      <line x1={padL} x2={W - padR} y1={y(buf)} y2={y(buf)} stroke="var(--cx-warn)" strokeDasharray="4 3" />
      <text x={W - padR} y={y(buf) - 3} textAnchor="end" fontSize="9" fill="var(--cx-warn)">
        {t('ui.bufferLabel')}
      </text>
      {bars.map(({ w, top, bottom }, i) => (
        <rect
          key={w.index}
          x={xOf(i)}
          y={top}
          width={bw}
          height={Math.max(1, bottom - top)}
          fill={w.netEur >= 0 ? 'var(--cx-ok)' : 'var(--cx-risk)'}
          opacity={0.75}
        />
      ))}
      <polyline points={line} fill="none" stroke="var(--cx-brass)" strokeWidth="1.6" />
      {r.weeks.map((w, i) =>
        w.belowBuffer ? (
          <rect key={`c${w.index}`} x={xOf(i)} y={H - padB + 3} width={bw} height={4} fill="var(--cx-risk)" />
        ) : null
      )}
      {[0, 12, 25, 38, 51].map((i) => (
        <text key={i} x={xOf(i) + bw / 2} y={H - 6} textAnchor="middle" fontSize="9" fill="var(--cx-text-2)">
          {t('ui.weekPrefixH')}{i + 1}
        </text>
      ))}
    </svg>
  );
}

interface BridgeRow {
  id: string;
  labelTr: string;
  amount: number;
  note: string;
}

export function bridgeRows(r: CashflowResult): BridgeRow[] {
  const t = r.totals;
  return [
    { id: 'open', labelTr: 'Açılış nakdi', amount: r.inputs.openingCashEur, note: 'Kullanıcı kasa açılış parametresi' },
    { id: 'coll', labelTr: 'Tahsilat', amount: t.collectionEur, note: 'Kanal tahakkuku + vade (pencere içi)' },
    { id: 'rel', labelTr: 'Teminat iadesi', amount: t.guaranteeReleaseEur, note: 'Teminat süresi dolunca serbest kalan tutar' },
    { id: 'fuel', labelTr: 'Yakıt (peşin)', amount: -t.fuelEur, note: 'Günlük yakıt × işletme günü; peşin ödenir' },
    { id: 'port', labelTr: 'Liman masrafları', amount: -t.portEur, note: 'Günlük liman masrafı × işletme günü' },
    { id: 'carbon', labelTr: 'Karbon', amount: -t.carbonEur, note: 'Günlük karbon bedeli × işletme günü' },
    { id: 'pay', labelTr: 'Personel', amount: -t.payrollEur, note: 'Aylık bordro × 12 ÷ 52 hafta' },
    { id: 'cls', labelTr: 'Klas / havuz', amount: -t.classEur, note: 'Havuz haftasında toplu + kalanı eşit dağılım' },
    { id: 'blk', labelTr: 'Teminat blokesi', amount: -t.guaranteeBlockEur, note: 'Bloke edilen nakit' },
    { id: 'close', labelTr: 'Kapanış nakdi', amount: r.closingCashEur, note: 'Açılış + Σ haftalık net' },
  ];
}

export const CashflowWaterfall52W: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const [otaDays, setOtaDays] = useState<15 | 30>(30);
  const [basis, setBasis] = useState<'net' | 'gross'>('net');
  const [buffer, setBuffer] = useState<number>(100_000);
  const [opening, setOpening] = useState<number>(120_000);
  const [guarantee, setGuarantee] = useState<number>(75_000);
  const [guaranteeWeeks, setGuaranteeWeeks] = useState<number>(26);
  const [dockWeek, setDockWeek] = useState<number>(0);

  const inp = useMemo(
    () =>
      buildCashflowInputs(ctx, {
        revenueBasis: basis,
        termsDays: termsWithOta(otaDays),
        bufferEur: buffer,
        openingCashEur: opening,
        dockWeek,
        guarantees: [
          {
            id: 'g1',
            labelTr: 'Liman teminat mektubu',
            amountEur: Math.max(0, guarantee),
            startWeek: 1,
            durationWeeks: guaranteeWeeks,
            blockedPct: 100,
          },
        ],
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ctx.commercial, ctx.maintenance, ctx.evalBundle, basis, otaDays, buffer, opening, dockWeek, guarantee, guaranteeWeeks]
  );
  const cmp = useMemo(() => (inp ? compareOtaTerms(inp) : null), [inp]);
  if (!inp || !cmp) {
    return (
      <ScreenRoot testId="screen-cashflow">
        <Section title={t('ui.cashflow52wTitle')}>
          <Note>{t('ui.cashflowNoRouteHint')}</Note>
        </Section>
      </ScreenRoot>
    );
  }
  const r = otaDays === 15 ? cmp.t15 : cmp.t30;
  const prov = modelProvenance(SOURCE_TR, now, 70);
  const crunchShown = r.crunchWeeks.slice(0, 8);
  const dockLabel = `Hafta ${r.dockWeekIndex + 1} (${fmtIsoTr(r.weeks[r.dockWeekIndex].startIso)})`;
  const peakWeek = r.weeks[r.minCashWeekIndex];

  const cmpRows = [
    { id: 'min', labelTr: 'En düşük nakit', a: cmp.t15.minCashEur, b: cmp.t30.minCashEur, d: cmp.deltaMinCashEur, money: true },
    { id: 'peak', labelTr: 'Zirve fonlama', a: cmp.t15.peakFundingNeedEur, b: cmp.t30.peakFundingNeedEur, d: cmp.deltaPeakFundingEur, money: true },
    { id: 'crunch', labelTr: 'Sıkışık hafta', a: cmp.t15.crunchWeeks.length, b: cmp.t30.crunchWeeks.length, d: cmp.t30.crunchWeeks.length - cmp.t15.crunchWeeks.length, money: false },
  ];

  return (
    <ScreenRoot testId="screen-cashflow">
      <Section
        title={t('ui.cashflow52wTitle')}
        subtitle={`${fmtIsoTr(r.weeks[0].startIso)} başlangıçlı 52 hafta · gelir ${basis === 'net' ? 'net (komisyon düşülmüş)' : 'brüt'} · açılış alacağı yok`}
      >
        <Segmented<'15' | '30'>
          label="Global OTA tahsilat vadesi"
          value={String(otaDays) as '15' | '30'}
          options={[
            { value: '15', labelTr: 'OTA T+15' },
            { value: '30', labelTr: 'OTA T+30' },
          ]}
          onChange={(v) => setOtaDays(v === '15' ? 15 : 30)}
        />
        <Segmented<'net' | 'gross'>
          label="Gelir bazı"
          value={basis}
          options={[
            { value: 'net', labelTr: 'Net gelir' },
            { value: 'gross', labelTr: 'Brüt gelir' },
          ]}
          onChange={setBasis}
        />
        <SliderField
          label="Güvenlik tamponu"
          value={buffer}
          min={0}
          max={400_000}
          step={10_000}
          format={fmtEur}
          onChange={setBuffer}
        />
        <NumberField label="Açılış nakdi (€) — kasa parametresi" value={opening} min={0} step={10_000} onChange={(v) => setOpening(Number.isFinite(v) ? v : 0)} />
        <NumberField label="Liman teminatı (€) — kasa parametresi" value={guarantee} min={0} step={5_000} onChange={(v) => setGuarantee(Number.isFinite(v) ? v : 0)} />
        <SliderField label="Teminat bloke süresi" value={guaranteeWeeks} min={4} max={52} unit="hafta" onChange={setGuaranteeWeeks} />
        <SelectField
          label="Havuz haftası"
          value={String(dockWeek)}
          options={[
            { value: '0', labelTr: `Otomatik (en düşük sezon haftası)` },
            ...Array.from({ length: 52 }, (_, i) => ({ value: String(i + 1), labelTr: `Hafta ${i + 1}` })),
          ]}
          onChange={(v) => setDockWeek(Number(v))}
        />
        <Note>{t('ui.drydockWeekLabel')} {dockLabel}{t('ui.drydockCashNote')}</Note>
      </Section>

      <Section title={t('ui.summaryTitle')} subtitle={`OTA T+${otaDays} senaryosu`}>
        <div aria-live="polite" data-testid="cash-result">
          <Kpis
            testId="cash-kpis"
            items={[
              { labelTr: 'En düşük nakit', value: fmtSignedEur(r.minCashEur), sub: `Hafta ${peakWeek.index + 1}` },
              { labelTr: 'Zirve fonlama', value: fmtEur(r.peakFundingNeedEur), sub: `Tampon ${fmtEur(buffer)} için` },
              { labelTr: 'Sıkışık hafta', value: `${r.crunchWeeks.length} / 52`, sub: 'Nakit < tampon' },
              { labelTr: 'Kapanış nakdi', value: fmtSignedEur(r.closingCashEur) },
            ]}
          />
        </div>
        {r.crunchWeeks.length > 0 ? (
          <div>
            <Pill tone="risk">{t('ui.belowBufferPrefix')} {r.crunchWeeks.length} {t('ui.weeksExistSuffix')}</Pill>
          </div>
        ) : (
          <div>
            <Pill tone="ok">{t('ui.allWeeksAboveBuffer')}</Pill>
          </div>
        )}
        <FreshnessBadge provenance={prov} evidence={peakFundingEvidence(r)} />
      </Section>

      <Section title={t('ui.waterfallCumCashTitle')} subtitle="Yeşil: net giriş haftası · Kırmızı: net çıkış haftası · Altın çizgi: kümülatif nakit · Alttaki kırmızı çizgi: sıkışık hafta">
        <CashWaterfallChart r={r} />
        <FreshnessBadge provenance={prov} evidence={minCashEvidence(r)} />
      </Section>

      <Section title={t('ui.otaTermsTitle')} subtitle="Diğer tüm girdiler aynı; yalnızca global OTA tahsilat günü değişir">
        <DataTable<(typeof cmpRows)[number]>
          testId="cash-ota-compare"
          caption="OTA vade karşılaştırması"
          rows={cmpRows}
          rowKey={(x) => x.id}
          rowProvenance={() => prov}
          rowEvidence={(x) => (x.id === 'crunch' ? crunchCountEvidence(otaDays === 15 ? cmp.t15 : cmp.t30) : x.id === 'peak' ? comparisonEvidence(cmp) : minCashEvidence(cmp.t30))}
          columns={[
            { key: 'l', headerTr: 'Gösterge', widthPct: 31, render: (x) => x.labelTr },
            { key: 'a', headerTr: 'T+15', numeric: true, widthPct: 23, render: (x) => (x.money ? fmtSignedEur(x.a) : fmtInt(x.a)) },
            { key: 'b', headerTr: 'T+30', numeric: true, widthPct: 23, render: (x) => (x.money ? fmtSignedEur(x.b) : fmtInt(x.b)) },
            { key: 'd', headerTr: 'Fark', numeric: true, widthPct: 23, render: (x) => (x.money ? fmtSignedEur(x.d) : (x.d > 0 ? '+' : '') + fmtInt(x.d)) },
          ]}
        />
        <Note>
          {t('ui.otaDiffNote')}
        </Note>
      </Section>

      <Section title={t('ui.cashBridgeTitle')} subtitle="Açılıştan kapanışa 52 haftalık toplamlar">
        <DataTable<BridgeRow>
          testId="cash-bridge"
          caption="Nakit köprüsü"
          rows={bridgeRows(r)}
          rowKey={(b) => b.id}
          rowProvenance={() => prov}
          rowEvidence={(b) => bridgeEvidence(r, b.labelTr, b.amount, b.note)}
          columns={[
            { key: 'l', headerTr: 'Kalem', widthPct: 56, render: (b) => b.labelTr },
            { key: 'a', headerTr: '52 hafta', numeric: true, widthPct: 44, render: (b) => fmtSignedEur(b.amount) },
          ]}
        />
      </Section>

      <Section title={t('ui.crunchWeeksTitle')} subtitle="Kümülatif nakdin güvenlik tamponunun altına indiği haftalar">
        {crunchShown.length === 0 ? (
          <Note>{t('ui.noCrunchWeeksNote')}</Note>
        ) : (
          <DataTable<WeekRow>
            testId="cash-crunch"
            caption="Sıkışık haftalar"
            rows={crunchShown}
            rowKey={(w) => String(w.index)}
            rowProvenance={() => prov}
            rowEvidence={(w) => weekEvidence(r, w)}
            columns={[
              { key: 'w', headerTr: 'Hafta', widthPct: 34, render: (w) => `Hafta ${w.index + 1}` },
              { key: 'n', headerTr: 'Net', numeric: true, widthPct: 32, render: (w) => fmtSignedEur(w.netEur) },
              { key: 'c', headerTr: 'Kümülatif', numeric: true, widthPct: 34, render: (w) => fmtSignedEur(w.cumulativeEur) },
            ]}
          />
        )}
        {r.crunchWeeks.length > crunchShown.length ? (
          <Note>{t('ui.ellipsisAndPrefix')} {r.crunchWeeks.length - crunchShown.length} {t('ui.moreWeeksSuffix')}</Note>
        ) : null}
      </Section>

      <Section title={t('ui.channelCollectionTerms')} subtitle="OTA anahtarı yalnızca global OTA satırını değiştirir">
        <DataTable
          testId="cash-channels"
          caption="Kanal tahsilatları"
          rows={r.channels}
          rowKey={(c) => c.id}
          rowProvenance={() => prov}
          rowEvidence={(c) => channelEvidence(c, basis)}
          columns={[
            { key: 'n', headerTr: 'Kanal', widthPct: 38, render: (c) => c.nameTr },
            { key: 't', headerTr: 'Vade', numeric: true, widthPct: 14, render: (c) => `T+${c.termDays}` },
            { key: 'i', headerTr: 'Pencere içi', numeric: true, widthPct: 24, render: (c) => fmtEur(c.collectedInWindowEur) },
            { key: 'b', headerTr: 'Dışına kayan', numeric: true, widthPct: 24, render: (c) => fmtEur(c.beyondWindowEur) },
          ]}
        />
        <FreshnessBadge provenance={prov} evidence={collectionTotalEvidence(r)} />
      </Section>
    </ScreenRoot>
  );
};
