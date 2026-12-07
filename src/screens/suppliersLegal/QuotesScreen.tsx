import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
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
  SliderField,
  fmtEur,
  fmtNum,
  fmtPct,
} from '../../ui/primitives';
import {
  DEFAULT_SAMPLE_SCORECARD,
  SCORECARD_LABEL_TR,
  SUPPLIER_CATEGORIES,
  SUPPLIER_SAMPLE_NOTE_TR,
  compareSupplierQuotes,
  defaultSampleQuotes,
  evaluateSupplierScorecard,
  type QuoteInput,
  type ScoredQuote,
  type SupplierCategoryId,
  type SupplierScorecardRow,
} from '../../engines/suppliersLegal/quotes';

export const QuotesScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const [category, setCategory] = useState<SupplierCategoryId>('bunkering');
  const [quotesByCat, setQuotesByCat] = useState<Record<string, QuoteInput[]>>(() => ({
    bunkering: defaultSampleQuotes('bunkering'),
  }));
  const [eurTry, setEurTry] = useState<number>(38);
  const [wPrice, setWPrice] = useState<number>(45);
  const [wLead, setWLead] = useState<number>(20);
  const [wQuality, setWQuality] = useState<number>(25);
  const [wTerms, setWTerms] = useState<number>(10);
  const [newLabel, setNewLabel] = useState<string>('');
  const [newAmount, setNewAmount] = useState<number>(12500);
  const [newCurrency, setNewCurrency] = useState<'EUR' | 'TRY'>('EUR');
  const [newLeadDays, setNewLeadDays] = useState<number>(5);
  const [newTermsDays, setNewTermsDays] = useState<number>(30);
  const [newQuality, setNewQuality] = useState<number>(85);

  const activeQuotes = useMemo(
    () => quotesByCat[category] ?? defaultSampleQuotes(category),
    [quotesByCat, category]
  );

  const updateQuote = (id: string, patch: Partial<QuoteInput>) => {
    setQuotesByCat((prev) => {
      const list = prev[category] ?? defaultSampleQuotes(category);
      return {
        ...prev,
        [category]: list.map((q) => (q.id === id ? { ...q, ...patch } : q)),
      };
    });
  };

  const addQuote = () => {
    const cleanLabel = newLabel.trim();
    if (!cleanLabel) return;
    setQuotesByCat((prev) => {
      const list = prev[category] ?? defaultSampleQuotes(category);
      const created: QuoteInput = {
        id: `q-${category}-${Date.now()}-${list.length}`,
        category,
        labelTr: cleanLabel,
        amount: Math.max(0, newAmount),
        currency: newCurrency,
        leadTimeDays: Math.max(0, newLeadDays),
        paymentTermDays: Math.max(0, newTermsDays),
        qualityScore: Math.max(0, Math.min(100, newQuality)),
      };
      return {
        ...prev,
        [category]: [...list, created],
      };
    });
    setNewLabel('');
  };

  const result = useMemo(
    () =>
      compareSupplierQuotes({
        quotes: activeQuotes,
        weights: { price: wPrice, leadTime: wLead, quality: wQuality, terms: wTerms },
        eurTryRate: eurTry,
      }),
    [activeQuotes, wPrice, wLead, wQuality, wTerms, eurTry]
  );

  const scorecard = useMemo(() => evaluateSupplierScorecard(DEFAULT_SAMPLE_SCORECARD), []);
  const hasVaultData = activeQuotes.length > 0 || scorecard.length > 0;
  const prov = modelProvenance('Yerel Tedarikçi Kasası (USER_VAULT)', now, hasVaultData ? 90 : 40);

  const quoteEvidence = (q: ScoredQuote): CalcEvidence => ({
    titleTr: `${q.labelTr} — ağırlıklı skor`,
    formulaTr: 'Skor = w_fiyat·N_fiyat + w_teslim·N_teslim + w_kalite·N_kalite + w_vade·N_vade',
    inputs: [
      { labelTr: 'EUR karşılığı', value: fmtEur(q.amountEur) },
      { labelTr: 'Fiyat normalize', value: `${fmtNum(q.priceNorm, 1)} (w=${fmtPct(result.normalizedWeights.price * 100, 0)})` },
      { labelTr: 'Teslim normalize', value: `${fmtNum(q.leadNorm, 1)} (w=${fmtPct(result.normalizedWeights.leadTime * 100, 0)})` },
      { labelTr: 'Kalite normalize', value: `${fmtNum(q.qualityNorm, 1)} (w=${fmtPct(result.normalizedWeights.quality * 100, 0)})` },
      { labelTr: 'Vade normalize', value: `${fmtNum(q.termsNorm, 1)} (w=${fmtPct(result.normalizedWeights.terms * 100, 0)})` },
    ],
    resultLabelTr: 'Ağırlıklı skor',
    resultValue: `${fmtNum(q.weightedScore, 1)} / 100 (Sıra #${q.rank})`,
    basisTr: SUPPLIER_SAMPLE_NOTE_TR,
  });

  return (
    <ScreenRoot testId="screen-quotes">
      <Section
        title={t('screens.quotes.title')}
        subtitle="Min-max normalizasyonla fiyat, teslimat, kalite ve vade skorlaması"
        right={<Pill tone={hasVaultData ? 'ok' : 'warn'}>{hasVaultData ? 'Yerel Kasa Aktif' : 'Kasa Kaydı Bekleniyor'}</Pill>}
      >
        <Note>{SUPPLIER_SAMPLE_NOTE_TR}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 8 }}>
          <SelectField
            label="Hizmet / tedarik kategorisi"
            value={category}
            options={SUPPLIER_CATEGORIES.map((c) => ({ value: c.id, labelTr: c.labelTr }))}
            onChange={(v) => setCategory(v as SupplierCategoryId)}
          />
          <NumberField label="EUR/TRY kuru (varsayım)" value={eurTry} min={10} max={100} step={0.5} onChange={setEurTry} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <SliderField label="Fiyat ağırlığı" value={wPrice} min={0} max={100} unit="%" onChange={setWPrice} />
          <SliderField label="Kalite ağırlığı" value={wQuality} min={0} max={100} unit="%" onChange={setWQuality} />
          <SliderField label="Teslim süresi ağırlığı" value={wLead} min={0} max={100} unit="%" onChange={setWLead} />
          <SliderField label="Ödeme vadesi ağırlığı" value={wTerms} min={0} max={100} unit="%" onChange={setWTerms} />
        </div>
        <Note>
          {t('screens.quotes.weightsLine', {
            price: fmtNum(result.normalizedWeights.price * 100, 0),
            quality: fmtNum(result.normalizedWeights.quality * 100, 0),
            delivery: fmtNum(result.normalizedWeights.leadTime * 100, 0),
            payment: fmtNum(result.normalizedWeights.terms * 100, 0),
          })}
        </Note>
      </Section>

      <Section title={t('screens.quotes.summaryTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: 'En iyi teklif',
                value: result.bestQuote ? result.bestQuote.labelTr : '—',
                sub: result.bestQuote ? `${fmtNum(result.bestQuote.weightedScore, 1)} puan` : undefined,
              },
              {
                labelTr: 'En pahalıya göre tasarruf',
                value: fmtEur(result.savingsVsHighestEur),
                sub: `Ortalamaya göre: ${fmtEur(result.savingsVsAverageEur)}`,
              },
            ]}
          />
          <FreshnessBadge
            provenance={prov}
            evidence={
              result.bestQuote
                ? quoteEvidence(result.bestQuote)
                : {
                    titleTr: 'Ağırlık normalizasyon denklemi',
                    formulaTr: 'w_i = Girdi_i / Σ Girdi',
                    inputs: [
                      { labelTr: 'Fiyat ağırlığı', value: fmtPct(result.normalizedWeights.price * 100, 0) },
                      { labelTr: 'Kalite ağırlığı', value: fmtPct(result.normalizedWeights.quality * 100, 0) },
                    ],
                    resultLabelTr: 'Kasa durumu',
                    resultValue: 'Kayıt bekleniyor (MISSING_USER_DATA)',
                  }
            }
          />
        </div>
      </Section>

      <Section title={t('screens.quotes.editTitle')}>
        <div
          style={{
            border: '1px solid var(--cx-line)',
            borderRadius: 8,
            padding: '10px',
            marginBottom: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <strong style={{ fontSize: 12 }}>{t('screens.quotes.addFormHeading')}</strong>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 6 }}>
            <label className="cx-field">
              <span className="cx-label">{t('screens.quotes.vendorLabel')}</span>
              <input
                type="text"
                data-testid="quote-new-label"
                className="cx-input"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder={t('screens.quotes.vendorPlaceholder')}
              />
            </label>
            <SelectField
              label="Para Birimi"
              value={newCurrency}
              options={[
                { value: 'EUR', labelTr: 'EUR (€)' },
                { value: 'TRY', labelTr: 'TRY (₺)' },
              ]}
              onChange={(v) => setNewCurrency(v as 'EUR' | 'TRY')}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
            <NumberField label="Tutar" value={newAmount} min={0} step={50} onChange={setNewAmount} />
            <NumberField label="Teslim (gün)" value={newLeadDays} min={0} max={180} onChange={setNewLeadDays} />
            <NumberField label="Vade (gün)" value={newTermsDays} min={0} max={180} onChange={setNewTermsDays} />
            <NumberField label="Kalite (0–100)" value={newQuality} min={0} max={100} onChange={setNewQuality} />
          </div>
          <button
            type="button"
            data-testid="quote-add-btn"
            className="cx-btn"
            disabled={!newLabel.trim()}
            onClick={addQuote}
          >
            {t('screens.quotes.addButton')}
          </button>
        </div>
        <div className="cx-stack-sm">
          {activeQuotes.map((q) => (
            <div key={q.id} style={{ border: '1px solid var(--cx-line)', borderRadius: 8, padding: '8px 10px' }}>
              <div className="cx-between" style={{ marginBottom: 6 }}>
                <strong style={{ fontSize: 12 }}>{q.labelTr}</strong>
                <span className="cx-note">{q.currency}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                <NumberField
                  label={`Tutar (${q.currency})`}
                  value={q.amount}
                  min={0}
                  step={10}
                  onChange={(v) => updateQuote(q.id, { amount: v })}
                />
                <NumberField
                  label="Teslim (gün)"
                  value={q.leadTimeDays}
                  min={0}
                  max={180}
                  onChange={(v) => updateQuote(q.id, { leadTimeDays: v })}
                />
                <NumberField
                  label="Kalite (0–100)"
                  value={q.qualityScore}
                  min={0}
                  max={100}
                  onChange={(v) => updateQuote(q.id, { qualityScore: v })}
                />
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title={t('screens.quotes.rankingTitle')}>
        <DataTable<ScoredQuote>
          testId="quotes-ranking-table"
          columns={[
            { key: 'lbl', headerTr: 'Teklif', widthPct: 36, render: (q) => q.labelTr },
            { key: 'eur', headerTr: 'Tutar (€)', numeric: true, widthPct: 24, render: (q) => fmtEur(q.amountEur) },
            { key: 'trm', headerTr: 'Vade', numeric: true, widthPct: 16, render: (q) => `${q.paymentTermDays}g` },
            {
              key: 'scr',
              headerTr: 'Skor',
              numeric: true,
              widthPct: 24,
              render: (q) => (
                <Pill tone={q.rank === 1 ? 'ok' : 'neutral'}>
                  #{q.rank} · {fmtNum(q.weightedScore, 1)}
                </Pill>
              ),
            },
          ]}
          rows={result.rows}
          rowKey={(q) => q.id}
          rowProvenance={() => prov}
          rowEvidence={quoteEvidence}
        />
      </Section>

      <Section title={t('screens.quotes.scorecardTitle')} subtitle="Güçlü ≥80 · İzlemede 60–79 · Riskli <60">
        <DataTable<SupplierScorecardRow>
          testId="supplier-scorecard-table"
          columns={[
            { key: 'lbl', headerTr: 'Tedarikçi', widthPct: 40, render: (r) => r.labelTr },
            { key: 'otd', headerTr: 'Zamanında', numeric: true, widthPct: 18, render: (r) => fmtPct(r.onTimeDeliveryPct, 0) },
            { key: 'scr', headerTr: 'Skor', numeric: true, widthPct: 18, render: (r) => fmtNum(r.score, 1) },
            {
              key: 'st',
              headerTr: 'Durum',
              widthPct: 24,
              render: (r) => (
                <Pill tone={r.status === 'strong' ? 'ok' : r.status === 'watch' ? 'warn' : 'risk'}>
                  {SCORECARD_LABEL_TR[r.status]}
                </Pill>
              ),
            },
          ]}
          rows={scorecard}
          rowKey={(r) => r.id}
          rowProvenance={() => prov}
          rowEvidence={(r) => ({
            titleTr: `${r.labelTr} — karne puanı`,
            formulaTr: 'Skor = 0,45×OTD + 0,55×Kalite − min(25, Sapma×2,5) − min(30, Olay×6)',
            inputs: [
              { labelTr: 'Zamanında teslim (OTD)', value: fmtPct(r.onTimeDeliveryPct, 0) },
              { labelTr: 'Kalite uygunluğu', value: fmtPct(r.qualityPct, 0) },
              { labelTr: 'Fiyat sapması', value: fmtPct(r.priceVariancePct, 1) },
              { labelTr: 'Olay sayısı (12 ay)', value: r.incidentCount },
            ],
            resultLabelTr: 'Karne puanı',
            resultValue: `${fmtNum(r.score, 1)} / 100 (${SCORECARD_LABEL_TR[r.status]})`,
          })}
        />
      </Section>
    </ScreenRoot>
  );
};
