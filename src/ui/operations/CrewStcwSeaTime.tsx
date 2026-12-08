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
import { useI18n } from '../../i18n';

const DOC_SHORT: Record<CrewDocId, string> = {
  coc: 'YET',
  gmdss: 'GMD',
  basic_safety: 'TEM',
  crowd_mgmt: 'KAL',
  hsc_type: 'HSC',
  medical: 'SAĞ',
  passport: 'PAS',
};

const BAND_SYMBOL: Record<DocBand, string> = { expired: '✕', d30: '30', d60: '60', d90: '90', valid: '✓' };
const BAND_COLOR: Record<DocBand, string> = {
  expired: 'var(--cx-risk)',
  d30: 'var(--cx-risk)',
  d60: 'var(--cx-warn)',
  d90: 'var(--cx-info)',
  valid: 'var(--cx-ok)',
};

const SOURCE_TR = 'Yerel Mürettebat Kasası (USER_VAULT) + STCW / MLC kuralları';

export const CrewStcwSeaTime: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const todayDay = localDayNumber(now);
  const [roster, setRoster] = useState<CrewMemberRecord[]>(() => getVaultCrewRoster());
  const [openRole, setOpenRole] = useState<string | null>(null);
  const [tpl, setTpl] = useState<RestTemplateId>('on4off8');
  const [cyclic, setCyclic] = useState<'cyc' | 'once'>('cyc');

  const evals = useMemo(() => roster.map((m) => evaluateMember(m, todayDay)), [roster, todayDay]);
  const summary = useMemo(() => summarizeRoster(evals), [evals]);
  const rest = useMemo(() => checkRestCompliance(planFromTemplate(tpl), { cyclic: cyclic === 'cyc' }), [tpl, cyclic]);
  const prov = modelProvenance(SOURCE_TR, now, 65);
  const tplLabel = REST_TEMPLATES.find((item) => item.id === tpl)?.labelTr ?? '';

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
      const next = [...rs, createBlankCrewRoleRecord(missing.id, now)];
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
              aria-label={`${e.roleNameTr} — ${d.nameTr} bitiş tarihi`}
              value={d.enteredExpiryIso}
              onChange={(ev) => setExpiry(e.member.roleId, d.docId, ev.target.value)}
              style={{ maxWidth: 160 }}
            />
            <span className="cx-num">{d.invalidDate ? 'Tarih geçersiz' : `${fmtInt(d.daysLeft)} gün kaldı`}</span>
          </div>
          {d.medicalOverMax ? (
            <Note>{t('ui.mlcEndExceededPrefix')} {fmtIsoTr(d.effectiveExpiryIso)} {t('ui.setAsSuffix')}</Note>
          ) : null}
        </div>
      ))}
      <div className="cx-stack-sm" style={{ gap: 4 }}>
        <strong>{t('ui.seaTimeHeading')}</strong>
        <div className="cx-num">
          {t('ui.totalLabel')} {fmtInt(e.seaTime.totalSeaDays)} {t('ui.daysOnDutyMid')} {fmtInt(e.seaTime.rankSeaDays)} {t('ui.daysLowerUnit')}
        </div>
        {e.seaTime.meets === null ? (
          <Note>{e.seaTime.ruleTr}</Note>
        ) : (
          <>
            <div>
              <Pill tone={e.seaTime.meets ? 'ok' : 'warn'}>
                {e.seaTime.meets
                  ? `${e.seaTime.nextCertTr}: hizmet şartı sağlanıyor`
                  : `${e.seaTime.nextCertTr}: ${fmtInt(e.seaTime.shortfallDays ?? 0)} gün eksik`}
              </Pill>
            </div>
            <Note>
              {e.seaTime.ruleTr} {t('ui.requiredTotalLabel')} {fmtInt(e.seaTime.requiredTotalDays ?? 0)} {t('ui.daysLowerUnit')}
              {e.seaTime.reducedRuleApplied ? ' (24 ay kuralı uygulandı)' : ''}.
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
        subtitle="Görev × belge matrisi · 90 / 60 / 30 gün uyarıları"
        right={<Pill tone="info">{roster.length} {t('ui.rolesRecordedSuffix')}</Pill>}
      >
        <Note>
          {t('ui.crewZeroFakeNote')}
        </Note>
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
              { labelTr: 'Süresi dolan', value: fmtInt(summary.expired) },
              { labelTr: '30 gün içinde', value: fmtInt(summary.d30) },
              { labelTr: '60 gün içinde', value: fmtInt(summary.d60) },
              { labelTr: '90 gün içinde', value: fmtInt(summary.d90) },
            ]}
          />
        </div>
        <FreshnessBadge provenance={prov} evidence={rosterSummaryEvidence(summary)} />
      </Section>

      <Section title={t('ui.roleCertMatrixTitle')} subtitle="✓ geçerli · 90/60/30 kalan gün bandı · ✕ süresi dolmuş · – bu görevde yok">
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
                    {DOC_SHORT[d.id]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {evals.map((e) => (
                <tr key={e.member.roleId}>
                  <td style={{ fontSize: 11 }}>{e.member.code}</td>
                  {CREW_DOCS.map((d) => {
                    const ev = e.docs.find((x) => x.docId === d.id);
                    const band = ev?.status.band;
                    return (
                      <td
                        key={d.id}
                        style={{ textAlign: 'center', padding: '7px 2px', color: band ? BAND_COLOR[band] : 'var(--cx-text-3)', fontWeight: 650 }}
                        aria-label={`${e.roleNameTr} ${d.nameTr}: ${ev ? ev.status.labelTr : 'bu görevde yok'}`}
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
          {CREW_DOCS.map((d) => `${DOC_SHORT[d.id]}: ${d.nameTr}`).join(' · ')}
        </Note>
      </Section>

      <Section title={t('ui.rolesTitle')} subtitle="Bir görevi açın: belge tarihleri, kalan gün ve hizmet şartı">
        <div className="cx-stack-sm" data-testid="crew-roles">
          {evals.map((e) => {
            const open = openRole === e.member.roleId;
            const n = e.nearest;
            const st = n ? n.status : docStatus(9999);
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
                    {n ? `En yakın bitiş: ${n.nameTr} · ${fmtInt(n.daysLeft)} gün` : 'Belge kaydı yok'} {open ? '▲' : '▼'}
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
        subtitle="STCW Kodu A-VIII/1: 24 saatte ≥10 sa, 7 günde ≥77 sa, ≤2 periyot (biri ≥6 sa), dinlenmeler arası ≤14 sa"
      >
        <SelectField
          label="Vardiya şablonu"
          value={tpl}
          options={REST_TEMPLATES.map((item) => ({ value: item.id, labelTr: item.labelTr }))}
          onChange={(v) => setTpl(v as RestTemplateId)}
        />
        <Segmented<'cyc' | 'once'>
          label="Plan türü"
          value={cyclic}
          options={[
            { value: 'cyc', labelTr: 'Haftalık tekrar' },
            { value: 'once', labelTr: 'Tek seferlik' },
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
              { labelTr: 'Haftalık dinlenme', value: `${fmtInt(rest.totalRestHours)} sa`, sub: 'alt sınır 77' },
              { labelTr: 'En kötü 24 saat', value: `${fmtInt(rest.minRestIn24hWindow)} sa dinlenme`, sub: 'alt sınır 10' },
              { labelTr: 'En uzun çalışma', value: `${fmtInt(rest.longestWorkStretchHours)} sa`, sub: 'üst sınır 14' },
              { labelTr: 'Haftalık çalışma', value: `${fmtInt(rest.totalWorkHours)} sa` },
            ]}
          />
        </div>
        <FreshnessBadge provenance={prov} evidence={restResultEvidence(rest, tplLabel)} />
        <DataTable<DayRestSummary>
          testId="rest-days"
          caption="Günlük dinlenme"
          rows={rest.days}
          rowKey={(d) => String(d.day)}
          rowProvenance={() => prov}
          rowEvidence={(d) => restDayEvidence(d)}
          columns={[
            { key: 'g', headerTr: 'Gün', widthPct: 22, render: (d) => `Gün ${d.day + 1}` },
            { key: 'r', headerTr: 'Dinlenme', numeric: true, widthPct: 26, render: (d) => `${fmtInt(d.restHours)} sa` },
            { key: 'p', headerTr: 'Periyot', numeric: true, widthPct: 22, render: (d) => fmtInt(d.periodCount) },
            {
              key: 's',
              headerTr: 'Durum',
              widthPct: 30,
              render: (d) => <Pill tone={d.ok ? 'ok' : 'risk'}>{d.ok ? 'Uygun' : 'İhlal'}</Pill>,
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
            {rest.violations.length > 5 ? <Note>{t('ui.ellipsisAndPrefix')} {rest.violations.length - 5} {t('ui.moreViolationsSuffix')}</Note> : null}
          </div>
        ) : null}
        <Note>{t('ui.flagStateExemptionNote')}</Note>
      </Section>
    </ScreenRoot>
  );
};
