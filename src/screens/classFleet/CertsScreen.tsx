import React, { useMemo, useState } from 'react';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import type { CalcEvidence, EvidenceInput, Provenance } from '../../platform/types';
import { DataTable, Note, Pill, ScreenRoot, Section } from '../../ui/primitives';
import {
  CERT_BUCKETS,
  addMonthsIso,
  bucketCounts,
  buildCalendar,
  evaluateAllCertificates,
  isoToDay,
  type CertBucketId,
  type CertEvaluation,
} from '../../engines/classFleet/certificates';
import {
  fmtCalendarMonthLabel,
  fmtIsoDateLocale,
  fmtMonthShortLocale,
  localizeCertBucket,
  localizeCertDef,
  localizeCertSampleLabel,
} from '../screenLocale';
import { addShipCertificate, loadShipCertificates } from '../../data/browserCertificateStore';
import { CLASS_CERT_TO_VAULT_KIND, vaultExpiryOverrides } from '../../engines/classFleet/classVault';
import { validateImoNumber } from '../../data/imoVesselsRegistry';
import { useFinding } from '../finding';
import { CLASS_FINDINGS } from './findings';

const TONE_OF: Record<CertBucketId, 'risk' | 'warn' | 'info' | 'ok'> = Object.fromEntries(
  CERT_BUCKETS.map((b) => [b.id, b.tone])
) as Record<CertBucketId, 'risk' | 'warn' | 'info' | 'ok'>;

export function windowTextTr(e: CertEvaluation, locale?: CaelusLocale): string {
  if (e.expiryIso === null) {
    return pickLocaleText(
      {
        tr: 'Süresiz belge: tonaj değişmedikçe yenileme gerekmez.',
        en: 'Indefinite certificate: no renewal required unless tonnage changes.',
      },
      locale
    );
  }
  const w = e.window;
  if (w) {
    const label =
      w.kind === 'annual'
        ? pickLocaleText(
            {
              tr: 'Yıllık sörvey penceresi (±3 ay)',
              en: 'Annual survey window (±3 months)',
            },
            locale
          )
        : pickLocaleText(
            {
              tr: 'Ara doğrulama penceresi (2.–3. yıldönümü)',
              en: 'Intermediate verification window (2nd–3rd anniversary)',
            },
            locale
          );
    const state =
      w.status === 'open'
        ? pickLocaleText({ tr: 'açık', en: 'open', el: 'ανοιχτό', fr: 'ouvert' }, locale)
        : pickLocaleText(
            {
              tr: `${w.daysToOpen} gün sonra açılır`,
              en: `opens in ${w.daysToOpen} days`,
            },
            locale
          );
    return `${label}: ${fmtIsoDateLocale(w.openIso, locale)} – ${fmtIsoDateLocale(w.closeIso, locale)} (${state})`;
  }
  return pickLocaleText(
    {
      tr: `Yenileme sörveyi bitişten 3 ay önce açılır: ${fmtIsoDateLocale(addMonthsIso(e.expiryIso, -3), locale)}`,
      en: `Renewal survey opens 3 months before expiry: ${fmtIsoDateLocale(addMonthsIso(e.expiryIso, -3), locale)}`,
    },
    locale
  );
}

export function certEvidence(e: CertEvaluation, locale?: CaelusLocale): CalcEvidence {
  const d = e.def;
  const locDef = localizeCertDef(d, locale);
  const sampleLabel = localizeCertSampleLabel(locale);
  const indefiniteLabel = pickLocaleText(
    { tr: 'Süresiz', en: 'Indefinite', el: 'Αορίστου', fr: 'Illimité' },
    locale
  );
  const dayUnit = pickLocaleText({ tr: 'gün', en: 'days', el: 'ημ.', fr: 'j' }, locale);
  const inputs: EvidenceInput[] = [
    {
      labelTr: pickLocaleText({ tr: 'Bugün (İstanbul)', en: 'Today (UTC+3)' }, locale),
      value: fmtIsoDateLocale(e.todayIso, locale),
    },
    {
      labelTr: pickLocaleText({ tr: 'Bitiş tarihi', en: 'Expiry date' }, locale),
      value: e.expiryIso ? fmtIsoDateLocale(e.expiryIso, locale) : indefiniteLabel,
    },
    {
      labelTr: pickLocaleText({ tr: 'Geçerlilik', en: 'Validity' }, locale),
      value: locDef.validity,
    },
  ];
  if (e.issuedIso) {
    inputs.push({
      labelTr: pickLocaleText({ tr: 'Düzenlenme tarihi', en: 'Issue date' }, locale),
      value: fmtIsoDateLocale(e.issuedIso, locale),
    });
  }
  const steps: { labelTr: string; expression: string; value: string }[] = [];
  if (e.daysRemaining !== null && e.expiryIso) {
    steps.push({
      labelTr: pickLocaleText({ tr: 'Kalan gün', en: 'Days remaining' }, locale),
      expression: `${fmtIsoDateLocale(e.expiryIso, locale)} − ${fmtIsoDateLocale(e.todayIso, locale)}`,
      value: `${e.daysRemaining} ${dayUnit}`,
    });
    steps.push({
      labelTr: pickLocaleText({ tr: 'Kova kuralı', en: 'Bucket rule' }, locale),
      expression: pickLocaleText(
        {
          tr: '<0 Süresi doldu · 0–30 · 31–60 · 61–90 · >90 gün',
          en: '<0 Expired · 0–30 · 31–60 · 61–90 · >90 days',
        },
        locale
      ),
      value: localizeCertBucket(e.bucket, locale),
    });
  }
  steps.push({
    labelTr: pickLocaleText({ tr: 'Sörvey penceresi', en: 'Survey window' }, locale),
    expression: locDef.regime,
    value: windowTextTr(e, locale),
  });
  return {
    titleTr: locDef.title,
    formulaTr: pickLocaleText(
      {
        tr: 'Kalan gün = Bitiş tarihi − Bugün; kova: 30 / 60 / 90 gün sınırları',
        en: 'Days remaining = Expiry date − Today; buckets: 30 / 60 / 90 day thresholds',
      },
      locale
    ),
    inputs,
    steps,
    resultLabelTr: pickLocaleText({ tr: 'Durum', en: 'Status' }, locale),
    resultValue:
      e.daysRemaining === null
        ? indefiniteLabel
        : `${localizeCertBucket(e.bucket, locale)} (${e.daysRemaining} ${dayUnit})`,
    basisTr: `${locDef.basis} ${
      e.edited
        ? pickLocaleText(
            { tr: 'Tarih kullanıcı tarafından girildi.', en: 'Date entered by user.' },
            locale
          )
        : `${sampleLabel}.`
    }`,
  };
}

export const CertsScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [, bumpVault] = useState(0);
  const imoRaw = ctx.vessel?.imo ? String(ctx.vessel.imo) : '';
  const imo = imoRaw && validateImoNumber(imoRaw) ? imoRaw : null;
  // Kasa her çizimde okunur: P&I panosu ya da Liman Girişi aynı kasaya yazmış olabilir.
  const vaultDates = imo ? vaultExpiryOverrides(loadShipCertificates(imo)) : {};
  const vaultKey = JSON.stringify(vaultDates);
  const merged = useMemo(
    () => ({ ...(JSON.parse(vaultKey) as Record<string, string>), ...overrides }),
    [vaultKey, overrides]
  );
  const vaultCount = Object.keys(vaultDates).length;

  const saveToVault = (defId: string) => {
    const kind = CLASS_CERT_TO_VAULT_KIND[defId];
    const date = overrides[defId];
    if (!imo || !kind || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    addShipCertificate(imo, { kind, expiresOn: date });
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[defId];
      return next;
    });
    bumpVault((n) => n + 1);
  };

  const evals = useMemo(() => evaluateAllCertificates(now, merged), [now, merged]);
  const counts = useMemo(() => bucketCounts(evals), [evals]);
  const calendar = useMemo(() => buildCalendar(evals, now, 12), [evals, now]);
  const maxCal = Math.max(1, ...calendar.map((c) => c.expiryIds.length));
  const sampleLabel = localizeCertSampleLabel(locale);
  const dayUnit = pickLocaleText({ tr: 'gün', en: 'd', el: 'ημ.', fr: 'j' }, locale);
  const indefiniteLabel = pickLocaleText(
    { tr: 'Süresiz', en: 'Indefinite', el: 'Αορίστου', fr: 'Illimité' },
    locale
  );

  const provenanceOf = (e: CertEvaluation): Provenance =>
    e.edited
      ? modelProvenance(
          pickLocaleText(
            {
              tr: 'Kullanıcı girdisi — tarih doğrulanmalı',
              en: 'User input — verify date against original certificate',
            },
            locale
          ),
          now,
          65
        )
      : modelProvenance(sampleLabel, now, e.def.reliability);

  const titleOf = (id: string) => {
    const found = evals.find((e) => e.def.id === id);
    return found ? localizeCertDef(found.def, locale).title : id;
  };

  const dated = evals.filter((e) => e.daysRemaining !== null && e.expiryIso !== null).sort((a, b) => a.daysRemaining! - b.daysRemaining!);
  const next = dated[0];
  const say = CLASS_FINDINGS[locale].certs;
  useFinding({
    title: !next ? say.none : counts.expired > 0 ? say.expired(counts.expired) : say.next(next.daysRemaining!),
    lead: next ? say.ends(localizeCertDef(next.def, locale).title, fmtIsoDateLocale(next.expiryIso!, locale)) : say.noneLead,
  });

  const calStartLabel = fmtCalendarMonthLabel(calendar[0].year, calendar[0].month, locale);
  const calEndLabel = fmtCalendarMonthLabel(
    calendar[calendar.length - 1].year,
    calendar[calendar.length - 1].month,
    locale
  );

  return (
    <ScreenRoot testId="screen-certs">
      <Section
        title={t('screens.certs.title')}
        subtitle={pickLocaleText(
          {
            tr: 'Bitiş tarihlerini değiştirin; kovalar ve takvim anında yenilenir.',
            en: 'Edit expiry dates; buckets and the 12-month calendar update immediately.',
          },
          locale
        )}
      >
        <Note>
          {`${sampleLabel}. ${t('screens.certs.annualWindowLead')}`}
        </Note>
        <Note>
          <span data-testid="cert-vault-note">
            {imo
              ? pickLocaleText(
                  {
                    tr: `IMO ${imo} için gemi belge kasasından ${vaultCount} tarih kullanılıyor. Değiştirdiğiniz tarihi satırdaki düğmeyle kasaya kaydedin; P&I panosu ve Liman Girişi de aynı kaydı görür.`,
                    en: `Using ${vaultCount} dates from the ship certificate vault for IMO ${imo}. Save a changed date with the button on its row; the P&I board and Port Entry read the same record.`,
                  },
                  locale
                )
              : pickLocaleText(
                  {
                    tr: 'Gemi seçilmedi: değiştirdiğiniz tarihler yalnızca bu oturumda kalır.',
                    en: 'No ship selected: changed dates stay for this session only.',
                  },
                  locale
                )}
          </span>
        </Note>
        <div className="cx-kpis" data-testid="cert-buckets" aria-live="polite">
          {CERT_BUCKETS.map((b) => (
            <div className="cx-kpi" key={b.id} data-testid={`bucket-${b.id}`}>
              <div className="cx-kpi-l">{localizeCertBucket(b.id, locale)}</div>
              <div className="cx-kpi-v cx-num" data-testid={`bucket-count-${b.id}`}>
                {counts[b.id]}
              </div>
              <div className="cx-kpi-s">{t('screens.certs.certUnit')}</div>
            </div>
          ))}
        </div>
      </Section>

      <Section title={t('screens.certs.calendarTitle')} subtitle={`${calStartLabel} – ${calEndLabel}`}>
        <div
          data-testid="cert-calendar"
          role="list"
          aria-label={t('screens.certs.calendarAria')}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(12, minmax(0, 1fr))',
            gap: 2,
            width: '100%',
          }}
        >
          {calendar.map((c) => {
            const n = c.expiryIds.length;
            const heightPct = n === 0 ? 4 : 12 + (n / maxCal) * 88;
            const monthLabel = fmtCalendarMonthLabel(c.year, c.month, locale);
            const monthShort = fmtMonthShortLocale(c.month, locale);
            const expiresPrefix = pickLocaleText({ tr: 'Biter', en: 'Expires' }, locale);
            const windowPrefix = pickLocaleText(
              { tr: 'Sörvey penceresi', en: 'Survey window' },
              locale
            );
            return (
              <div
                key={c.key}
                role="listitem"
                data-testid={`cal-${c.key}`}
                aria-label={pickLocaleText(
                  {
                    tr: `${monthLabel}: ${n} sertifika bitiyor, ${c.windowIds.length} sörvey penceresi açık`,
                    en: `${monthLabel}: ${n} expiring, ${c.windowIds.length} open survey windows`,
                  },
                  locale
                )}
                title={
                  [
                    ...c.expiryIds.map((id) => `${expiresPrefix}: ${titleOf(id)}`),
                    ...c.windowIds.map((id) => `${windowPrefix}: ${titleOf(id)}`),
                  ].join('\n') || pickLocaleText({ tr: 'Kayıt yok', en: 'No records' }, locale)
                }
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 2,
                  fontSize: 12,
                  border: '1px solid var(--cx-line)',
                  borderRadius: 4,
                  padding: '4px 0',
                }}
              >
                <div style={{ height: 40, width: '60%', display: 'flex', alignItems: 'flex-end' }}>
                  <div
                    style={{
                      width: '100%',
                      height: `${heightPct}%`,
                      background: n > 0 ? 'var(--cx-warn)' : 'var(--cx-line-strong)',
                      borderRadius: 2,
                    }}
                  />
                </div>
                <span className="cx-num" data-testid={`cal-expiry-${c.key}`} style={{ fontWeight: 650 }}>
                  {n}
                </span>
                <span className="cx-num cx-muted" data-testid={`cal-window-${c.key}`}>
                  {c.windowIds.length}
                </span>
                <span>{monthShort}</span>
              </div>
            );
          })}
        </div>
        <Note>{t('screens.certs.calendarNote')}</Note>
      </Section>

      <Section title={t('screens.certs.listTitle')}>
        <DataTable<CertEvaluation>
          testId="cert-table"
          caption={pickLocaleText(
            { tr: 'Sertifika listesi', en: 'Certificate list' },
            locale
          )}
          rows={evals}
          rowKey={(e) => e.def.id}
          rowProvenance={provenanceOf}
          rowEvidence={(e) => certEvidence(e, locale)}
          columns={[
            {
              key: 'cert',
              headerTr: pickLocaleText(
                { tr: 'Sertifika ve bitiş', en: 'Certificate & expiry' },
                locale
              ),
              widthPct: 62,
              render: (e) => {
                const locDef = localizeCertDef(e.def, locale);
                return (
                  <div className="cx-stack-sm" style={{ gap: 4, overflowWrap: 'anywhere' }}>
                    <div>
                      <strong>{locDef.title}</strong>
                      <div className="cx-note">
                        {locDef.regime} · {locDef.validity}
                      </div>
                    </div>
                    {e.expiryIso !== null || e.def.validityYears !== null ? (
                      <div className="cx-field" style={{ gap: 2 }}>
                        <label className="cx-label" htmlFor={`cert-date-${e.def.id}`}>
                          {t('screens.certs.expiryDate')}
                        </label>
                        <input
                          id={`cert-date-${e.def.id}`}
                          data-testid={`cert-date-${e.def.id}`}
                          type="date"
                          value={merged[e.def.id] ?? e.def.sampleExpiryIso ?? ''}
                          onChange={(ev) => {
                            const v = ev.target.value;
                            setOverrides((prev) => ({ ...prev, [e.def.id]: v }));
                          }}
                          aria-label={pickLocaleText(
                            {
                              tr: `${locDef.title} — bitiş tarihi`,
                              en: `${locDef.title} — expiry date`,
                            },
                            locale
                          )}
                          style={{ maxWidth: '100%' }}
                        />
                        {imo && CLASS_CERT_TO_VAULT_KIND[e.def.id] && overrides[e.def.id] ? (
                          <button
                            type="button"
                            className="cx-btn"
                            data-testid={`cert-save-${e.def.id}`}
                            onClick={() => saveToVault(e.def.id)}
                          >
                            {pickLocaleText(
                              { tr: 'Kasaya kaydet', en: 'Save to vault', el: 'Αποθήκευση', fr: 'Enregistrer' },
                              locale
                            )}
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <div className="cx-note">{t('screens.certs.indefinite')}</div>
                    )}
                    <div className="cx-note">{windowTextTr(e, locale)}</div>
                    {!e.edited ? <div className="cx-note cx-muted">{sampleLabel}</div> : null}
                  </div>
                );
              },
            },
            {
              key: 'days',
              headerTr: pickLocaleText({ tr: 'Kalan', en: 'Left' }, locale),
              numeric: true,
              widthPct: 16,
              render: (e) => (
                <span className="cx-num" data-testid={`cert-days-${e.def.id}`}>
                  {e.daysRemaining === null ? '—' : `${e.daysRemaining} ${dayUnit}`}
                </span>
              ),
            },
            {
              key: 'bucket',
              headerTr: pickLocaleText({ tr: 'Durum', en: 'Status' }, locale),
              widthPct: 22,
              render: (e) => (
                <span data-testid={`cert-bucket-${e.def.id}`}>
                  <Pill tone={TONE_OF[e.bucket]}>
                    {e.daysRemaining === null
                      ? indefiniteLabel
                      : localizeCertBucket(e.bucket, locale)}
                  </Pill>
                </span>
              ),
            },
          ]}
        />
      </Section>
    </ScreenRoot>
  );
};

/** Re-export for external date input validation. */
export const isValidIsoDate = (s: string): boolean => Number.isFinite(isoToDay(s));
