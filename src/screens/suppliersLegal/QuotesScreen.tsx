import React, { useMemo, useState } from 'react';
import { useFinding } from '../finding';
import { SUPPLIER_FINDINGS } from './findings';
import { pickLocaleText, useI18n } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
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
} from '../../ui/primitives';
import {
  DEFAULT_SAMPLE_SCORECARD,
  SUPPLIER_CATEGORIES,
  compareSupplierQuotes,
  defaultSampleQuotes,
  evaluateSupplierScorecard,
  type QuoteInput,
  type ScoredQuote,
  type SupplierCategoryId,
  type SupplierScorecardRow,
} from '../../engines/suppliersLegal/quotes';
import {
  fmtLocaleEur,
  fmtLocaleNum,
  fmtLocalePct,
  localizeScorecardStatus,
  localizeSupplierCategory,
  localizeSupplierSampleNote,
} from '../screenLocale';

export const QuotesScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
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
  const sampleNote = localizeSupplierSampleNote(locale);
  const prov = modelProvenance(
    pickLocaleText(
      {
        tr: 'Yerel Tedarikçi Kasası (USER_VAULT)',
        en: 'Local Supplier Vault (USER_VAULT)',
      },
      locale
    ),
    now,
    hasVaultData ? 90 : 40
  );
  const dayShort = pickLocaleText({ tr: 'g', en: 'd', el: 'η', fr: 'j' }, locale);

  const say = SUPPLIER_FINDINGS[locale].quotes;
  useFinding(
    result.bestQuote
      ? { title: say.best(result.bestQuote.labelTr), lead: say.saves(fmtLocaleNum(result.bestQuote.weightedScore, 0, locale), fmtLocaleEur(result.savingsVsHighestEur, locale)) }
      : { title: say.none, lead: say.noneLead }
  );

  const quoteEvidence = (q: ScoredQuote): CalcEvidence => ({
    titleTr: pickLocaleText(
      { tr: `${q.labelTr} — ağırlıklı skor`, en: `${q.labelTr} — weighted score` },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Skor = w_fiyat·N_fiyat + w_teslim·N_teslim + w_kalite·N_kalite + w_vade·N_vade',
        en: 'Score = w_price·N_price + w_lead·N_lead + w_quality·N_quality + w_terms·N_terms',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'EUR karşılığı', en: 'EUR equivalent' }, locale),
        value: fmtLocaleEur(q.amountEur, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Fiyat normalize', en: 'Normalized price' }, locale),
        value: `${fmtLocaleNum(q.priceNorm, 1, locale)} (w=${fmtLocalePct(result.normalizedWeights.price * 100, 0, locale)})`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Teslim normalize', en: 'Normalized lead time' }, locale),
        value: `${fmtLocaleNum(q.leadNorm, 1, locale)} (w=${fmtLocalePct(result.normalizedWeights.leadTime * 100, 0, locale)})`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Kalite normalize', en: 'Normalized quality' }, locale),
        value: `${fmtLocaleNum(q.qualityNorm, 1, locale)} (w=${fmtLocalePct(result.normalizedWeights.quality * 100, 0, locale)})`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Vade normalize', en: 'Normalized payment terms' }, locale),
        value: `${fmtLocaleNum(q.termsNorm, 1, locale)} (w=${fmtLocalePct(result.normalizedWeights.terms * 100, 0, locale)})`,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Ağırlıklı skor', en: 'Weighted score' }, locale),
    resultValue: pickLocaleText(
      {
        tr: `${fmtLocaleNum(q.weightedScore, 1, 'tr')} / 100 (Sıra #${q.rank})`,
        en: `${fmtLocaleNum(q.weightedScore, 1, 'en')} / 100 (Rank #${q.rank})`,
      },
      locale
    ),
    basisTr: sampleNote,
  });

  return (
    <ScreenRoot testId="screen-quotes">
      <Section
        title={t('screens.quotes.title')}
        subtitle={pickLocaleText(
          {
            tr: 'Min-max normalizasyonla fiyat, teslimat, kalite ve vade skorlaması',
            en: 'Min-max normalized scoring across price, lead time, quality, and payment terms',
          },
          locale
        )}
        right={
          <Pill tone={hasVaultData ? 'ok' : 'warn'}>
            {hasVaultData
              ? pickLocaleText({ tr: 'Yerel Kasa Aktif', en: 'Local Vault Active' }, locale)
              : pickLocaleText({ tr: 'Kasa Kaydı Bekleniyor', en: 'Awaiting Vault Record' }, locale)}
          </Pill>
        }
      >
        <Note>{sampleNote}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 8 }}>
          <SelectField
            label={pickLocaleText(
              { tr: 'Hizmet / tedarik kategorisi', en: 'Service / supply category' },
              locale
            )}
            value={category}
            options={SUPPLIER_CATEGORIES.map((c) => ({
              value: c.id,
              labelTr: localizeSupplierCategory(c.id, locale),
            }))}
            onChange={(v) => setCategory(v as SupplierCategoryId)}
          />
          <NumberField
            label={pickLocaleText(
              { tr: 'EUR/TRY kuru (varsayım)', en: 'EUR/TRY rate (assumption)' },
              locale
            )}
            value={eurTry}
            min={10}
            max={100}
            step={0.5}
            onChange={setEurTry}
          />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <SliderField
            label={pickLocaleText({ tr: 'Fiyat ağırlığı', en: 'Price weight' }, locale)}
            value={wPrice}
            min={0}
            max={100}
            unit="%"
            onChange={setWPrice}
          />
          <SliderField
            label={pickLocaleText({ tr: 'Kalite ağırlığı', en: 'Quality weight' }, locale)}
            value={wQuality}
            min={0}
            max={100}
            unit="%"
            onChange={setWQuality}
          />
          <SliderField
            label={pickLocaleText({ tr: 'Teslim süresi ağırlığı', en: 'Lead time weight' }, locale)}
            value={wLead}
            min={0}
            max={100}
            unit="%"
            onChange={setWLead}
          />
          <SliderField
            label={pickLocaleText({ tr: 'Ödeme vadesi ağırlığı', en: 'Payment terms weight' }, locale)}
            value={wTerms}
            min={0}
            max={100}
            unit="%"
            onChange={setWTerms}
          />
        </div>
        <Note>
          {t('screens.quotes.weightsLine', {
            price: fmtLocaleNum(result.normalizedWeights.price * 100, 0, locale),
            quality: fmtLocaleNum(result.normalizedWeights.quality * 100, 0, locale),
            delivery: fmtLocaleNum(result.normalizedWeights.leadTime * 100, 0, locale),
            payment: fmtLocaleNum(result.normalizedWeights.terms * 100, 0, locale),
          })}
        </Note>
      </Section>

      <Section title={t('screens.quotes.summaryTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: pickLocaleText({ tr: 'En iyi teklif', en: 'Best quote' }, locale),
                value: result.bestQuote ? result.bestQuote.labelTr : '—',
                sub: result.bestQuote
                  ? pickLocaleText(
                      {
                        tr: `${fmtLocaleNum(result.bestQuote.weightedScore, 1, 'tr')} puan`,
                        en: `${fmtLocaleNum(result.bestQuote.weightedScore, 1, 'en')} pts`,
                      },
                      locale
                    )
                  : undefined,
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'En pahalıya göre tasarruf', en: 'Savings vs. highest bid' },
                  locale
                ),
                value: fmtLocaleEur(result.savingsVsHighestEur, locale),
                sub: pickLocaleText(
                  {
                    tr: `Ortalamaya göre: ${fmtLocaleEur(result.savingsVsAverageEur, 'tr')}`,
                    en: `Vs. average: ${fmtLocaleEur(result.savingsVsAverageEur, 'en')}`,
                  },
                  locale
                ),
              },
            ]}
          />
          <FreshnessBadge
            provenance={prov}
            evidence={
              result.bestQuote
                ? quoteEvidence(result.bestQuote)
                : {
                    titleTr: pickLocaleText(
                      { tr: 'Ağırlık normalizasyon denklemi', en: 'Weight normalization equation' },
                      locale
                    ),
                    formulaTr: pickLocaleText(
                      { tr: 'w_i = Girdi_i / Σ Girdi', en: 'w_i = Input_i / Σ Input' },
                      locale
                    ),
                    inputs: [
                      {
                        labelTr: pickLocaleText({ tr: 'Fiyat ağırlığı', en: 'Price weight' }, locale),
                        value: fmtLocalePct(result.normalizedWeights.price * 100, 0, locale),
                      },
                      {
                        labelTr: pickLocaleText(
                          { tr: 'Kalite ağırlığı', en: 'Quality weight' },
                          locale
                        ),
                        value: fmtLocalePct(result.normalizedWeights.quality * 100, 0, locale),
                      },
                    ],
                    resultLabelTr: pickLocaleText({ tr: 'Kasa durumu', en: 'Vault status' }, locale),
                    resultValue: pickLocaleText(
                      {
                        tr: 'Kayıt bekleniyor (MISSING_USER_DATA)',
                        en: 'Awaiting records (MISSING_USER_DATA)',
                      },
                      locale
                    ),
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
              label={pickLocaleText({ tr: 'Para Birimi', en: 'Currency' }, locale)}
              value={newCurrency}
              options={[
                { value: 'EUR', labelTr: 'EUR (€)' },
                { value: 'TRY', labelTr: 'TRY (₺)' },
              ]}
              onChange={(v) => setNewCurrency(v as 'EUR' | 'TRY')}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
            <NumberField
              label={pickLocaleText({ tr: 'Tutar', en: 'Amount' }, locale)}
              value={newAmount}
              min={0}
              step={50}
              onChange={setNewAmount}
            />
            <NumberField
              label={pickLocaleText({ tr: 'Teslim (gün)', en: 'Lead (days)' }, locale)}
              value={newLeadDays}
              min={0}
              max={180}
              onChange={setNewLeadDays}
            />
            <NumberField
              label={pickLocaleText({ tr: 'Vade (gün)', en: 'Terms (days)' }, locale)}
              value={newTermsDays}
              min={0}
              max={180}
              onChange={setNewTermsDays}
            />
            <NumberField
              label={pickLocaleText({ tr: 'Kalite (0–100)', en: 'Quality (0–100)' }, locale)}
              value={newQuality}
              min={0}
              max={100}
              onChange={setNewQuality}
            />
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
            <div
              key={q.id}
              style={{ border: '1px solid var(--cx-line)', borderRadius: 8, padding: '8px 10px' }}
            >
              <div className="cx-between" style={{ marginBottom: 6 }}>
                <strong style={{ fontSize: 12 }}>{q.labelTr}</strong>
                <span className="cx-note">{q.currency}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                <NumberField
                  label={pickLocaleText(
                    { tr: `Tutar (${q.currency})`, en: `Amount (${q.currency})` },
                    locale
                  )}
                  value={q.amount}
                  min={0}
                  step={10}
                  onChange={(v) => updateQuote(q.id, { amount: v })}
                />
                <NumberField
                  label={pickLocaleText({ tr: 'Teslim (gün)', en: 'Lead (days)' }, locale)}
                  value={q.leadTimeDays}
                  min={0}
                  max={180}
                  onChange={(v) => updateQuote(q.id, { leadTimeDays: v })}
                />
                <NumberField
                  label={pickLocaleText({ tr: 'Kalite (0–100)', en: 'Quality (0–100)' }, locale)}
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
            {
              key: 'lbl',
              headerTr: pickLocaleText({ tr: 'Teklif', en: 'Quote' }, locale),
              widthPct: 36,
              render: (q) => q.labelTr,
            },
            {
              key: 'eur',
              headerTr: pickLocaleText({ tr: 'Tutar (€)', en: 'Amount (€)' }, locale),
              numeric: true,
              widthPct: 24,
              render: (q) => fmtLocaleEur(q.amountEur, locale),
            },
            {
              key: 'trm',
              headerTr: pickLocaleText({ tr: 'Vade', en: 'Terms' }, locale),
              numeric: true,
              widthPct: 16,
              render: (q) => `${q.paymentTermDays}${dayShort}`,
            },
            {
              key: 'scr',
              headerTr: pickLocaleText({ tr: 'Skor', en: 'Score' }, locale),
              numeric: true,
              widthPct: 24,
              render: (q) => (
                <Pill tone={q.rank === 1 ? 'ok' : 'neutral'}>
                  {`#${q.rank} · ${fmtLocaleNum(q.weightedScore, 1, locale)}`}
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

      <Section
        title={t('screens.quotes.scorecardTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Güçlü ≥80 · İzlemede 60–79 · Riskli <60',
            en: 'Strong ≥80 · Watchlist 60–79 · At Risk <60',
          },
          locale
        )}
      >
        <DataTable<SupplierScorecardRow>
          testId="supplier-scorecard-table"
          columns={[
            {
              key: 'lbl',
              headerTr: pickLocaleText({ tr: 'Tedarikçi', en: 'Supplier' }, locale),
              widthPct: 40,
              render: (r) => r.labelTr,
            },
            {
              key: 'otd',
              headerTr: pickLocaleText({ tr: 'Zamanında', en: 'On-time' }, locale),
              numeric: true,
              widthPct: 18,
              render: (r) => fmtLocalePct(r.onTimeDeliveryPct, 0, locale),
            },
            {
              key: 'scr',
              headerTr: pickLocaleText({ tr: 'Skor', en: 'Score' }, locale),
              numeric: true,
              widthPct: 18,
              render: (r) => fmtLocaleNum(r.score, 1, locale),
            },
            {
              key: 'st',
              headerTr: pickLocaleText({ tr: 'Durum', en: 'Status' }, locale),
              widthPct: 24,
              render: (r) => (
                <Pill tone={r.status === 'strong' ? 'ok' : r.status === 'watch' ? 'warn' : 'risk'}>
                  {localizeScorecardStatus(r.status, locale)}
                </Pill>
              ),
            },
          ]}
          rows={scorecard}
          rowKey={(r) => r.id}
          rowProvenance={() => prov}
          rowEvidence={(r) => ({
            titleTr: pickLocaleText(
              { tr: `${r.labelTr} — karne puanı`, en: `${r.labelTr} — scorecard rating` },
              locale
            ),
            formulaTr: pickLocaleText(
              {
                tr: 'Skor = 0,45×OTD + 0,55×Kalite − min(25, Sapma×2,5) − min(30, Olay×6)',
                en: 'Score = 0.45×OTD + 0.55×Quality − min(25, Variance×2.5) − min(30, Incidents×6)',
              },
              locale
            ),
            inputs: [
              {
                labelTr: pickLocaleText({ tr: 'Zamanında teslim (OTD)', en: 'On-time delivery (OTD)' }, locale),
                value: fmtLocalePct(r.onTimeDeliveryPct, 0, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Kalite uygunluğu', en: 'Quality compliance' }, locale),
                value: fmtLocalePct(r.qualityPct, 0, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Fiyat sapması', en: 'Price variance' }, locale),
                value: fmtLocalePct(r.priceVariancePct, 1, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Olay sayısı (12 ay)', en: 'Incidents (12m)' }, locale),
                value: r.incidentCount,
              },
            ],
            resultLabelTr: pickLocaleText({ tr: 'Karne puanı', en: 'Scorecard rating' }, locale),
            resultValue: `${fmtLocaleNum(r.score, 1, locale)} / 100 (${localizeScorecardStatus(r.status, locale)})`,
          })}
        />
      </Section>
    </ScreenRoot>
  );
};
