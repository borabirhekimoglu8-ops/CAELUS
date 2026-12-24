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
  SelectField,
  Segmented,
  fmtInt,
} from '../primitives';
import {
  CREW_DOCS,
  CREW_ROLES,
  createBlankCrewRoleRecord,
  evaluateMember,
  getVaultCrewRoster,
  setVaultCrewRoster,
  summarizeRoster,
  docStatus,
  type CrewDocId,
  type CrewMemberRecord,
  type DocBand,
  type MemberEvaluation,
} from '../../engines/financeCrewSeason/stcw';
import { fmtIsoTr, isoOfDay, localDayNumber, parseIsoDay } from '../../engines/financeCrewSeason/dateUtil';
import {
  REST_TEMPLATES,
  checkRestCompliance,
  planFromTemplate,
  type DayRestSummary,
  type RestTemplateId,
} from '../../engines/financeCrewSeason/restHours';
import {
  memberEvidence,
  restDayEvidence,
  restResultEvidence,
  restViolationEvidence,
  rosterSummaryEvidence,
} from '../../engines/financeCrewSeason/evidence';
import { pickLocaleText, useI18n } from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

const DOC_SHORT_BY_LOCALE: Record<ActiveLocaleCode, Record<CrewDocId, string>> = {
  tr: {
    coc: 'YET',
    gmdss: 'GMD',
    basic_safety: 'TEM',
    crowd_mgmt: 'KAL',
    hsc_type: 'HSC',
    medical: 'SAĞ',
    passport: 'PAS',
  },
  en: {
    coc: 'CoC',
    gmdss: 'GMD',
    basic_safety: 'BST',
    crowd_mgmt: 'CRD',
    hsc_type: 'HSC',
    medical: 'MED',
    passport: 'PAS',
  },
  el: {
    coc: 'CoC',
    gmdss: 'GMD',
    basic_safety: 'BST',
    crowd_mgmt: 'CRD',
    hsc_type: 'HSC',
    medical: 'ΙΑΤ',
    passport: 'ΔΙΑ',
  },
  fr: {
    coc: 'CoC',
    gmdss: 'GMD',
    basic_safety: 'BST',
    crowd_mgmt: 'FOU',
    hsc_type: 'HSC',
    medical: 'MÉD',
    passport: 'PAS',
  },
};

const BAND_SYMBOL: Record<DocBand, string> = { expired: '✕', d30: '30', d60: '60', d90: '90', missing: '?', valid: '✓' };
const BAND_COLOR: Record<DocBand, string> = {
  expired: 'var(--cx-risk)',
  d30: 'var(--cx-risk)',
  d60: 'var(--cx-warn)',
  d90: 'var(--cx-info)',
  missing: 'var(--cx-warn)',
  valid: 'var(--cx-ok)',
};

function fmtIsoDate(iso: string, locale: ActiveLocaleCode, intlLocale: string): string {
  if (locale === 'tr') return fmtIsoTr(iso);
  const ts = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ts)) return iso;
  return new Intl.DateTimeFormat(intlLocale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(ts));
}

export const CrewStcwSeaTime: React.FC = () => {
  const { t, locale, intlLocale } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const todayDay = localDayNumber(now);
  const [roster, setRoster] = useState<CrewMemberRecord[]>(() => getVaultCrewRoster());
  const [openRole, setOpenRole] = useState<string | null>(null);
  const [tpl, setTpl] = useState<RestTemplateId>('on4off8');
  const [cyclic, setCyclic] = useState<'cyc' | 'once'>('cyc');

  const evals = useMemo(() => roster.map((m) => evaluateMember(m, todayDay)), [roster, todayDay, locale]);
  const summary = useMemo(() => summarizeRoster(evals), [evals]);
  const rest = useMemo(() => checkRestCompliance(planFromTemplate(tpl), { cyclic: cyclic === 'cyc' }), [tpl, cyclic, locale]);
  const sourceLabel = pickLocaleText(
    {
      tr: 'Yerel Mürettebat Kasası (USER_VAULT) + STCW / MLC kuralları',
      en: 'Local Crew Vault (USER_VAULT) + STCW / MLC rules',
      el: 'Τοπικό Θησαυροφυλάκιο Πληρώματος (USER_VAULT) + κανόνες STCW / MLC',
      fr: 'Coffre Équipage local (USER_VAULT) + règles STCW / MLC',
    },
    locale
  );
  const prov = modelProvenance(sourceLabel, now, 65);
  const tplLabel = REST_TEMPLATES.find((item) => item.id === tpl)?.labelTr ?? '';
  const docShort = DOC_SHORT_BY_LOCALE[locale];
  const hrUnit = pickLocaleText({ tr: 'sa', en: 'h', el: 'ω', fr: 'h' }, locale);
  const dayWord = pickLocaleText({ tr: 'Gün', en: 'Day', el: 'Ημέρα', fr: 'Jour' }, locale);
  const daysLower = pickLocaleText({ tr: 'gün', en: 'days', el: 'ημέρες', fr: 'jours' }, locale);

  const setExpiry = (roleId: string, docId: CrewDocId, iso: string): void => {
    if (parseIsoDay(iso) === null) return;
    setRoster((rs) => {
      const next = rs.map((m) =>
        m.roleId === roleId ? { ...m, docs: { ...m.docs, [docId]: { ...m.docs[docId], expiryIso: iso } } } : m
      );
      setVaultCrewRoster(next);
      return next;
    });
  };

  const addNextMissingRole = (): void => {
    const existing = new Set(roster.map((r) => r.roleId));
    const missing = CREW_ROLES.find((r) => !existing.has(r.id));
    if (!missing) return;
    setRoster((rs) => {
      const next = [...rs, createBlankCrewRoleRecord(missing.id)];
      setVaultCrewRoster(next);
      return next;
    });
  };

  const renderDetail = (e: MemberEvaluation) => (
    <div className="cx-stack-sm" data-testid={`crew-detail-${e.member.roleId}`} style={{ padding: '8px 0 12px' }}>
      {e.docs.map((d) => (
        <div key={d.docId} className="cx-stack-sm" style={{ gap: 4 }}>
          <div className="cx-between">
            <strong style={{ overflowWrap: 'anywhere' }}>{d.nameTr}</strong>
            <Pill tone={d.status.tone}>{d.status.labelTr}</Pill>
          </div>
          <div className="cx-note">{d.regTr}</div>
          <div className="cx-row">
            <input
              type="date"
              aria-label={pickLocaleText(
                {
                  tr: `${e.roleNameTr} — ${d.nameTr} bitiş tarihi`,
                  en: `${e.roleNameTr} — ${d.nameTr} expiry date`,
                  el: `${e.roleNameTr} — ημερομηνία λήξης ${d.nameTr}`,
                  fr: `${e.roleNameTr} — date d’expiration ${d.nameTr}`,
                },
                locale
              )}
              value={d.enteredExpiryIso}
              onChange={(ev) => setExpiry(e.member.roleId, d.docId, ev.target.value)}
              style={{ maxWidth: 160 }}
            />
            <span className="cx-num">
              {d.invalidDate
                ? pickLocaleText({ tr: 'Tarih geçersiz', en: 'Invalid date', el: 'Μη έγκυρη ημερομηνία', fr: 'Date invalide' }, locale)
                : d.daysLeft === null
                  ? d.status.labelTr
                  : pickLocaleText(
                    {
                      tr: `${fmtInt(d.daysLeft)} gün kaldı`,
                      en: `${fmtInt(d.daysLeft)} days left`,
                      el: `απομένουν ${fmtInt(d.daysLeft)} ημέρες`,
                      fr: `${fmtInt(d.daysLeft)} jours restants`,
                    },
                    locale
                  )}
            </span>
          </div>
          {d.medicalOverMax ? (
            <Note>{t('ui.mlcEndExceededPrefix')} {fmtIsoDate(d.effectiveExpiryIso, locale, intlLocale)} {t('ui.setAsSuffix')}</Note>
          ) : null}
        </div>
      ))}
      <div className="cx-stack-sm" style={{ gap: 4 }}>
        <strong>{t('ui.seaTimeHeading')}</strong>
        <div className="cx-num">
          {t('ui.totalLabel')} {fmtInt(e.seaTime.totalSeaDays ?? Number.NaN)} {t('ui.daysOnDutyMid')} {fmtInt(e.seaTime.rankSeaDays ?? Number.NaN)} {t('ui.daysLowerUnit')}
        </div>
        {e.seaTime.meets === null ? (
          <Note>{e.seaTime.ruleTr}</Note>
        ) : (
          <>
            <div>
              <Pill tone={e.seaTime.meets ? 'ok' : 'warn'}>
                {e.seaTime.meets
                  ? pickLocaleText(
                      {
                        tr: `${e.seaTime.nextCertTr}: hizmet şartı sağlanıyor`,
                        en: `${e.seaTime.nextCertTr}: sea-service requirement met`,
                        el: `${e.seaTime.nextCertTr}: πληρούται η θαλάσσια υπηρεσία`,
                        fr: `${e.seaTime.nextCertTr} : temps de mer satisfait`,
                      },
                      locale
                    )
                  : pickLocaleText(
                      {
                        tr: `${e.seaTime.nextCertTr}: ${fmtInt(e.seaTime.shortfallDays ?? 0)} gün eksik`,
                        en: `${e.seaTime.nextCertTr}: ${fmtInt(e.seaTime.shortfallDays ?? 0)} days short`,
                        el: `${e.seaTime.nextCertTr}: λείπουν ${fmtInt(e.seaTime.shortfallDays ?? 0)} ημέρες`,
                        fr: `${e.seaTime.nextCertTr} : manque ${fmtInt(e.seaTime.shortfallDays ?? 0)} jours`,
                      },
                      locale
                    )}
              </Pill>
            </div>
            <Note>
              {e.seaTime.ruleTr} {t('ui.requiredTotalLabel')} {fmtInt(e.seaTime.requiredTotalDays ?? 0)} {t('ui.daysLowerUnit')}
              {e.seaTime.reducedRuleApplied
                ? pickLocaleText(
                    {
                      tr: ' (24 ay kuralı uygulandı)',
                      en: ' (24-month reduced rule applied)',
                      el: ' (εφαρμόστηκε ο κανόνας 24 μηνών)',
                      fr: ' (règle réduite de 24 mois appliquée)',
                    },
                    locale
                  )
                : ''}
              .
            </Note>
          </>
        )}
      </div>
      <FreshnessBadge provenance={prov} evidence={memberEvidence(e, isoOfDay(todayDay))} />
    </div>
  );

  return (
    <ScreenRoot testId="screen-matrix">
      <Section
        title={t('ui.crewDocsSeatimeTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Görev × belge matrisi · 90 / 60 / 30 gün uyarıları',
            en: 'Role × certificate matrix · 90 / 60 / 30-day expiry alerts',
            el: 'Πίνακας ρόλου × πιστοποιητικών · ειδοποιήσεις 90 / 60 / 30 ημερών',
            fr: 'Matrice fonction × certificats · alertes d’échéance 90 / 60 / 30 jours',
          },
          locale
        )}
        right={<Pill tone="info">{roster.length} {t('ui.rolesRecordedSuffix')}</Pill>}
      >
        <Note>{t('ui.crewZeroFakeNote')}</Note>
        {roster.length < CREW_ROLES.length ? (
          <div>
            <button type="button" className="cx-btn" onClick={addNextMissingRole}>
              {t('ui.addStcwRoleBtn')}
            </button>
          </div>
        ) : null}
        <div aria-live="polite" data-testid="crew-summary">
          <Kpis
            items={[
              {
                labelTr: pickLocaleText({ tr: 'Süresi dolan', en: 'Expired', el: 'Ληγμένα', fr: 'Expirés' }, locale),
                value: fmtInt(summary.expired),
              },
              {
                labelTr: pickLocaleText({ tr: '30 gün içinde', en: 'Within 30 days', el: 'Εντός 30 ημερών', fr: 'Sous 30 jours' }, locale),
                value: fmtInt(summary.d30),
              },
              {
                labelTr: pickLocaleText({ tr: '60 gün içinde', en: 'Within 60 days', el: 'Εντός 60 ημερών', fr: 'Sous 60 jours' }, locale),
                value: fmtInt(summary.d60),
              },
              {
                labelTr: pickLocaleText({ tr: '90 gün içinde', en: 'Within 90 days', el: 'Εντός 90 ημερών', fr: 'Sous 90 jours' }, locale),
                value: fmtInt(summary.d90),
              },
            ]}
          />
        </div>
        <FreshnessBadge provenance={prov} evidence={rosterSummaryEvidence(summary)} />
      </Section>

      <Section
        title={t('ui.roleCertMatrixTitle')}
        subtitle={pickLocaleText(
          {
            tr: '✓ geçerli · 90/60/30 kalan gün bandı · ✕ süresi dolmuş · – bu görevde yok',
            en: '✓ valid · 90/60/30 days-remaining band · ✕ expired · – not required for role',
            el: '✓ έγκυρο · 90/60/30 ζώνη ημερών · ✕ ληγμένο · – δεν απαιτείται στον ρόλο',
            fr: '✓ valide · bande 90/60/30 jours · ✕ expiré · – non requis pour le poste',
          },
          locale
        )}
      >
        <div className="cx-table-wrap" data-testid="crew-matrix">
          <table>
            <caption style={{ display: 'none' }}>{t('ui.roleCertMatrixCaption')}</caption>
            <colgroup>
              <col style={{ width: '23%' }} />
              {CREW_DOCS.map((d) => (
                <col key={d.id} style={{ width: '11%' }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{t('ui.roleHeader')}</th>
                {CREW_DOCS.map((d) => (
                  <th key={d.id} scope="col" title={d.nameTr} style={{ textAlign: 'center' }}>
                    {docShort[d.id]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {evals.map((e) => (
                <tr key={e.member.roleId}>
                  <td style={{ fontSize: 12 }}>{e.member.code}</td>
                  {CREW_DOCS.map((d) => {
                    const ev = e.docs.find((x) => x.docId === d.id);
                    const band = ev?.status.band;
                    return (
                      <td
                        key={d.id}
                        style={{
                          textAlign: 'center',
                          padding: '7px 2px',
                          color: band ? BAND_COLOR[band] : 'var(--cx-text-3)',
                          fontWeight: 650,
                        }}
                        aria-label={`${e.roleNameTr} ${d.nameTr}: ${
                          ev
                            ? ev.status.labelTr
                            : pickLocaleText(
                                {
                                  tr: 'bu görevde yok',
                                  en: 'not required for this role',
                                  el: 'δεν απαιτείται στον ρόλο',
                                  fr: 'non requis pour ce poste',
                                },
                                locale
                              )
                        }`}
                      >
                        {band ? BAND_SYMBOL[band] : '–'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>
          {CREW_DOCS.map((d) => `${docShort[d.id]}: ${d.nameTr}`).join(' · ')}
        </Note>
      </Section>

      <Section
        title={t('ui.rolesTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Bir görevi açın: belge tarihleri, kalan gün ve hizmet şartı',
            en: 'Expand a role to inspect certificate dates, days remaining, and sea-service criteria',
            el: 'Ανοίξτε έναν ρόλο για ημερομηνίες πιστοποιητικών, υπόλοιπο ημερών και θαλάσσια υπηρεσία',
            fr: 'Développez un poste pour consulter les dates de certificats et le temps de mer',
          },
          locale
        )}
      >
        <div className="cx-stack-sm" data-testid="crew-roles">
          {evals.map((e) => {
            const open = openRole === e.member.roleId;
            const n = e.nearest;
            const st = (e.docs.find((d) => d.status.band === e.worstBand) ?? n)?.status ?? docStatus(9999);
            return (
              <div key={e.member.roleId} style={{ borderBottom: '1px solid var(--cx-line)' }}>
                <button
                  type="button"
                  className="cx-btn"
                  aria-expanded={open}
                  aria-controls={`crew-d-${e.member.roleId}`}
                  onClick={() => setOpenRole(open ? null : e.member.roleId)}
                  style={{ width: '100%', textAlign: 'left', border: 'none', padding: '8px 2px' }}
                >
                  <span className="cx-between" style={{ width: '100%' }}>
                    <span style={{ overflowWrap: 'anywhere' }}>
                      <strong>{e.roleNameTr}</strong> <span className="cx-muted">({e.member.code})</span>
                    </span>
                    <Pill tone={st.tone}>{st.labelTr}</Pill>
                  </span>
                  <span className="cx-note" style={{ display: 'block' }}>
                    {n
                      ? `${pickLocaleText(
                          { tr: 'En yakın bitiş', en: 'Nearest expiry', el: 'Πλησιέστερη λήξη', fr: 'Prochaine échéance' },
                          locale
                        )}: ${n.nameTr} · ${fmtInt(n.daysLeft ?? Number.NaN)} ${daysLower}`
                      : pickLocaleText(
                          { tr: 'Belge kaydı yok', en: 'No certificate recorded', el: 'Χωρίς καταχωρημένο πιστοποιητικό', fr: 'Aucun certificat enregistré' },
                          locale
                        )}{' '}
                    {open ? '▲' : '▼'}
                  </span>
                </button>
                <div id={`crew-d-${e.member.roleId}`} hidden={!open}>
                  {open ? renderDetail(e) : null}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section
        title={t('ui.watchRestAuditTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'STCW Kodu A-VIII/1: 24 saatte ≥10 sa, 7 günde ≥77 sa, ≤2 periyot (biri ≥6 sa), dinlenmeler arası ≤14 sa',
            en: 'STCW Code A-VIII/1: ≥10h per 24h, ≥77h per 7 days, ≤2 rest periods (one ≥6h), ≤14h between rests',
            el: 'Κώδικας STCW A-VIII/1: ≥10ω/24ω, ≥77ω/7 ημέρες, ≤2 περίοδοι (μία ≥6ω), ≤14ω μεταξύ αναπαύσεων',
            fr: 'Code STCW A-VIII/1 : ≥10h/24h, ≥77h/7j, ≤2 périodes (dont une ≥6h), ≤14h entre repos',
          },
          locale
        )}
      >
        <SelectField
          label={pickLocaleText({ tr: 'Vardiya şablonu', en: 'Watch schedule template', el: 'Πρότυπο βαρδιών', fr: 'Modèle de quart' }, locale)}
          value={tpl}
          options={REST_TEMPLATES.map((item) => ({ value: item.id, labelTr: item.labelTr }))}
          onChange={(v) => setTpl(v as RestTemplateId)}
        />
        <Segmented<'cyc' | 'once'>
          label={pickLocaleText({ tr: 'Plan türü', en: 'Schedule mode', el: 'Τύπος πλάνου', fr: 'Type de planning' }, locale)}
          value={cyclic}
          options={[
            { value: 'cyc', labelTr: pickLocaleText({ tr: 'Haftalık tekrar', en: 'Weekly cyclic', el: 'Εβδομαδιαία επανάληψη', fr: 'Cyclique hebdo' }, locale) },
            { value: 'once', labelTr: pickLocaleText({ tr: 'Tek seferlik', en: 'Single week', el: 'Μία εβδομάδα', fr: 'Semaine unique' }, locale) },
          ]}
          onChange={setCyclic}
        />
        <div aria-live="polite" data-testid="rest-result" className="cx-stack-sm">
          <div>
            {rest.compliant ? (
              <Pill tone="ok">{t('ui.compliantNoViolations')}</Pill>
            ) : (
              <Pill tone="risk">{rest.violations.length} {t('ui.violationsLowerUnit')}</Pill>
            )}
          </div>
          <Kpis
            items={[
              {
                labelTr: pickLocaleText({ tr: 'Haftalık dinlenme', en: 'Weekly rest', el: 'Εβδομαδιαία ανάπαυση', fr: 'Repos hebdomadaire' }, locale),
                value: `${fmtInt(rest.totalRestHours)} ${hrUnit}`,
                sub: pickLocaleText({ tr: 'alt sınır 77', en: 'min limit 77', el: 'ελάχ. όριο 77', fr: 'min. 77h' }, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'En kötü 24 saat', en: 'Worst 24h window', el: 'Χειρότερο 24ωρο', fr: 'Pire fenêtre 24h' }, locale),
                value: pickLocaleText(
                  {
                    tr: `${fmtInt(rest.minRestIn24hWindow)} sa dinlenme`,
                    en: `${fmtInt(rest.minRestIn24hWindow)}h rest`,
                    el: `${fmtInt(rest.minRestIn24hWindow)}ω ανάπαυση`,
                    fr: `${fmtInt(rest.minRestIn24hWindow)}h repos`,
                  },
                  locale
                ),
                sub: pickLocaleText({ tr: 'alt sınır 10', en: 'min limit 10', el: 'ελάχ. όριο 10', fr: 'min. 10h' }, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'En uzun çalışma', en: 'Longest work stretch', el: 'Μέγιστη συνεχής εργασία', fr: 'Plus longue période travail' }, locale),
                value: `${fmtInt(rest.longestWorkStretchHours)} ${hrUnit}`,
                sub: pickLocaleText({ tr: 'üst sınır 14', en: 'max limit 14', el: 'μέγ. όριο 14', fr: 'max. 14h' }, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Haftalık çalışma', en: 'Weekly work', el: 'Εβδομαδιαία εργασία', fr: 'Travail hebdomadaire' }, locale),
                value: `${fmtInt(rest.totalWorkHours)} ${hrUnit}`,
              },
            ]}
          />
        </div>
        <FreshnessBadge provenance={prov} evidence={restResultEvidence(rest, tplLabel)} />
        <DataTable<DayRestSummary>
          testId="rest-days"
          caption={pickLocaleText({ tr: 'Günlük dinlenme', en: 'Daily rest summary', el: 'Ημερήσια ανάπαυση', fr: 'Repos quotidien' }, locale)}
          rows={rest.days}
          rowKey={(d) => String(d.day)}
          rowProvenance={() => prov}
          rowEvidence={(d) => restDayEvidence(d)}
          columns={[
            { key: 'g', headerTr: dayWord, widthPct: 22, render: (d) => `${dayWord} ${d.day + 1}` },
            {
              key: 'r',
              headerTr: pickLocaleText({ tr: 'Dinlenme', en: 'Rest', el: 'Ανάπαυση', fr: 'Repos' }, locale),
              numeric: true,
              widthPct: 26,
              render: (d) => `${fmtInt(d.restHours)} ${hrUnit}`,
            },
            {
              key: 'p',
              headerTr: pickLocaleText({ tr: 'Periyot', en: 'Periods', el: 'Περίοδοι', fr: 'Périodes' }, locale),
              numeric: true,
              widthPct: 22,
              render: (d) => fmtInt(d.periodCount),
            },
            {
              key: 's',
              headerTr: pickLocaleText({ tr: 'Durum', en: 'Status', el: 'Κατάσταση', fr: 'Statut' }, locale),
              widthPct: 30,
              render: (d) => (
                <Pill tone={d.ok ? 'ok' : 'risk'}>
                  {d.ok
                    ? pickLocaleText({ tr: 'Uygun', en: 'Compliant', el: 'Σύμφωνο', fr: 'Conforme' }, locale)
                    : pickLocaleText({ tr: 'İhlal', en: 'Violation', el: 'Παράβαση', fr: 'Infraction' }, locale)}
                </Pill>
              ),
            },
          ]}
        />
        {rest.violations.length > 0 ? (
          <div className="cx-stack-sm" data-testid="rest-violations">
            <strong>{t('ui.violationsHeading')}</strong>
            {rest.violations.slice(0, 5).map((v, i) => (
              <div key={`${v.rule}-${v.startHour}-${i}`} className="cx-stack-sm" style={{ gap: 4 }}>
                <Note>{v.detailTr}</Note>
                <FreshnessBadge provenance={prov} evidence={restViolationEvidence(v)} />
              </div>
            ))}
            {rest.violations.length > 5 ? (
              <Note>
                {t('ui.ellipsisAndPrefix')} {rest.violations.length - 5} {t('ui.moreViolationsSuffix')}
              </Note>
            ) : null}
          </div>
        ) : null}
        <Note>{t('ui.flagStateExemptionNote')}</Note>
      </Section>
    </ScreenRoot>
  );
};
