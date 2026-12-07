import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import type { CalcEvidence, EvidenceInput, Provenance } from '../../platform/types';
import { DataTable, Note, Pill, ScreenRoot, Section } from '../../ui/primitives';
import {
  BUCKET_LABEL_TR,
  CERT_BUCKETS,
  SAMPLE_LABEL_TR,
  addMonthsIso,
  bucketCounts,
  buildCalendar,
  evaluateAllCertificates,
  formatDateTr,
  isoToDay,
  type CertBucketId,
  type CertEvaluation,
} from '../../engines/classFleet/certificates';

const TONE_OF: Record<CertBucketId, 'risk' | 'warn' | 'info' | 'ok'> = Object.fromEntries(
  CERT_BUCKETS.map((b) => [b.id, b.tone])
) as Record<CertBucketId, 'risk' | 'warn' | 'info' | 'ok'>;

export function windowTextTr(e: CertEvaluation): string {
  if (e.expiryIso === null) return 'Süresiz belge: tonaj değişmedikçe yenileme gerekmez.';
  const w = e.window;
  if (w) {
    const label =
      w.kind === 'annual'
        ? 'Yıllık sörvey penceresi (±3 ay)'
        : 'Ara doğrulama penceresi (2.–3. yıldönümü)';
    const state = w.status === 'open' ? 'açık' : `${w.daysToOpen} gün sonra açılır`;
    return `${label}: ${formatDateTr(w.openIso)} – ${formatDateTr(w.closeIso)} (${state})`;
  }
  return `Yenileme sörveyi bitişten 3 ay önce açılır: ${formatDateTr(addMonthsIso(e.expiryIso, -3))}`;
}

export function certEvidence(e: CertEvaluation): CalcEvidence {
  const d = e.def;
  const inputs: EvidenceInput[] = [
    { labelTr: 'Bugün (İstanbul)', value: formatDateTr(e.todayIso) },
    { labelTr: 'Bitiş tarihi', value: e.expiryIso ? formatDateTr(e.expiryIso) : 'Süresiz' },
    { labelTr: 'Geçerlilik', value: d.validityTr },
  ];
  if (e.issuedIso) inputs.push({ labelTr: 'Düzenlenme tarihi', value: formatDateTr(e.issuedIso) });
  const steps: { labelTr: string; expression: string; value: string }[] = [];
  if (e.daysRemaining !== null && e.expiryIso) {
    steps.push({
      labelTr: 'Kalan gün',
      expression: `${formatDateTr(e.expiryIso)} − ${formatDateTr(e.todayIso)}`,
      value: `${e.daysRemaining} gün`,
    });
    steps.push({
      labelTr: 'Kova kuralı',
      expression: '<0 Süresi doldu · 0–30 · 31–60 · 61–90 · >90 gün',
      value: BUCKET_LABEL_TR[e.bucket],
    });
  }
  steps.push({ labelTr: 'Sörvey penceresi', expression: d.regimeTr, value: windowTextTr(e) });
  return {
    titleTr: d.titleTr,
    formulaTr: 'Kalan gün = Bitiş tarihi − Bugün; kova: 30 / 60 / 90 gün sınırları',
    inputs,
    steps,
    resultLabelTr: 'Durum',
    resultValue:
      e.daysRemaining === null
        ? 'Süresiz'
        : `${BUCKET_LABEL_TR[e.bucket]} (${e.daysRemaining} gün)`,
    basisTr: `${d.basisTr} ${e.edited ? 'Tarih kullanıcı tarafından girildi.' : SAMPLE_LABEL_TR + '.'}`,
  };
}

export const CertsScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const [overrides, setOverrides] = useState<Record<string, string>>({});

  const evals = useMemo(() => evaluateAllCertificates(now, overrides), [now, overrides]);
  const counts = useMemo(() => bucketCounts(evals), [evals]);
  const calendar = useMemo(() => buildCalendar(evals, now, 12), [evals, now]);
  const maxCal = Math.max(1, ...calendar.map((c) => c.expiryIds.length));

  const provenanceOf = (e: CertEvaluation): Provenance =>
    e.edited
      ? modelProvenance('Kullanıcı girdisi — tarih doğrulanmalı', now, 65)
      : modelProvenance(SAMPLE_LABEL_TR, now, e.def.reliability);

  const titleOf = (id: string) => evals.find((e) => e.def.id === id)?.def.titleTr ?? id;

  return (
    <ScreenRoot testId="screen-certs">
      <Section
        title={t('screens.certs.title')}
        subtitle="Bitiş tarihlerini değiştirin; kovalar ve takvim anında yenilenir."
      >
        <Note>
          {SAMPLE_LABEL_TR}. {t('screens.certs.annualWindowLead')}
        </Note>
        <div className="cx-kpis" data-testid="cert-buckets" aria-live="polite">
          {CERT_BUCKETS.map((b) => (
            <div className="cx-kpi" key={b.id} data-testid={`bucket-${b.id}`}>
              <div className="cx-kpi-l">{b.labelTr}</div>
              <div className="cx-kpi-v cx-num" data-testid={`bucket-count-${b.id}`}>
                {counts[b.id]}
              </div>
              <div className="cx-kpi-s">{t('screens.certs.certUnit')}</div>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title={t('screens.certs.calendarTitle')}
        subtitle={`${calendar[0].labelTr} – ${calendar[calendar.length - 1].labelTr}`}
      >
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
            return (
              <div
                key={c.key}
                role="listitem"
                data-testid={`cal-${c.key}`}
                aria-label={`${c.labelTr}: ${n} sertifika bitiyor, ${c.windowIds.length} sörvey penceresi açık`}
                title={
                  [
                    ...c.expiryIds.map((id) => `Biter: ${titleOf(id)}`),
                    ...c.windowIds.map((id) => `Sörvey penceresi: ${titleOf(id)}`),
                  ].join('\n') || 'Kayıt yok'
                }
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 2,
                  fontSize: 10.5,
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
                <span>{c.shortTr}</span>
              </div>
            );
          })}
        </div>
        <Note>
          {t('screens.certs.calendarNote')}
        </Note>
      </Section>

      <Section title={t('screens.certs.listTitle')}>
        <DataTable<CertEvaluation>
          testId="cert-table"
          caption="Sertifika listesi"
          rows={evals}
          rowKey={(e) => e.def.id}
          rowProvenance={provenanceOf}
          rowEvidence={certEvidence}
          columns={[
            {
              key: 'cert',
              headerTr: 'Sertifika ve bitiş',
              widthPct: 62,
              render: (e) => (
                <div className="cx-stack-sm" style={{ gap: 4, overflowWrap: 'anywhere' }}>
                  <div>
                    <strong>{e.def.titleTr}</strong>
                    <div className="cx-note">
                      {e.def.regimeTr} · {e.def.validityTr}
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
                        value={overrides[e.def.id] ?? e.def.sampleExpiryIso ?? ''}
                        onChange={(ev) => {
                          const v = ev.target.value;
                          setOverrides((prev) => ({ ...prev, [e.def.id]: v }));
                        }}
                        aria-label={`${e.def.titleTr} — bitiş tarihi`}
                        style={{ maxWidth: '100%' }}
                      />
                    </div>
                  ) : (
                    <div className="cx-note">{t('screens.certs.indefinite')}</div>
                  )}
                  <div className="cx-note">{windowTextTr(e)}</div>
                  {!e.edited ? <div className="cx-note cx-muted">{SAMPLE_LABEL_TR}</div> : null}
                </div>
              ),
            },
            {
              key: 'days',
              headerTr: 'Kalan',
              numeric: true,
              widthPct: 16,
              render: (e) => (
                <span className="cx-num" data-testid={`cert-days-${e.def.id}`}>
                  {e.daysRemaining === null ? '—' : `${e.daysRemaining} gün`}
                </span>
              ),
            },
            {
              key: 'bucket',
              headerTr: 'Durum',
              widthPct: 22,
              render: (e) => (
                <span data-testid={`cert-bucket-${e.def.id}`}>
                  <Pill tone={TONE_OF[e.bucket]}>
                    {e.daysRemaining === null ? 'Süresiz' : BUCKET_LABEL_TR[e.bucket]}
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

/** Dışarıdan yeniden kullanım için: tarih girdisi doğrulaması. */
export const isValidIsoDate = (s: string): boolean => Number.isFinite(isoToDay(s));
