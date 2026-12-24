import React, { useId, useMemo, useState } from 'react';
import { pickLocaleText, useI18n } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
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
} from '../../ui/primitives';
import { evaluateClassAndMaintenanceCosts } from '../../commercial/salesAndClassMaintenance';
import {
  IACS_CURRENT_MEMBERS,
  IACS_FORMER_MEMBERS,
  IACS_MEMBERS,
  filterIacsMembers,
  iacsFeeProfile,
  type IacsMember,
  type IacsScope,
} from '../../engines/classFleet/iacs';
import { useFinding } from '../finding';
import { CLASS_FINDINGS } from './findings';
import { IACS_PROVENANCE, iacsMemberEvidence } from './shared';
import {
  fmtLocaleInt,
  fmtLocaleNum,
  localizeClassSociety,
  localizeIacsMember,
} from '../screenLocale';

function MemberDetail({ member }: { member: IacsMember }) {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
  const profile = iacsFeeProfile(member);
  const loc = localizeIacsMember(member, locale);
  const societyLoc = profile ? localizeClassSociety(profile.id, locale) : null;
  const costs = profile
    ? evaluateClassAndMaintenanceCosts({
        vessel: ctx.vessel,
        societyId: profile.id,
        scenario: 'baseline',
      })
    : null;
  // Without a ship whose measurements are known there is no fee to show: zero would read as free.
  const formattedSurveyFee = costs && costs.annualClassSurveyEur > 0 ? `${fmtLocaleInt(costs.annualClassSurveyEur, locale)} €` : '—';
  const baselineSuffix = ctx.vessel
    ? pickLocaleText(
        {
          tr: ` (${ctx.vessel.name}, Baz plan)`,
          en: ` (${ctx.vessel.name}, Baseline plan)`,
        },
        locale
      )
    : pickLocaleText(
        { tr: ' (bir gemi seçince hesaplanır)', en: ' (worked out once a ship is chosen)', el: ' (υπολογίζεται όταν επιλεγεί πλοίο)', fr: ' (calculé dès qu’un navire est choisi)' },
        locale
      );

  return (
    <div className="cx-stack-sm" data-testid="iacs-detail" aria-live="polite">
      <div className="cx-between">
        <strong style={{ overflowWrap: 'anywhere' }}>
          {member.abbr} — {loc.name}
        </strong>
        <Pill tone={member.status === 'member' ? 'ok' : 'warn'}>{loc.status}</Pill>
      </div>
      <dl
        style={{
          margin: 0,
          display: 'grid',
          gridTemplateColumns: 'minmax(0,38%) minmax(0,1fr)',
          gap: '4px 10px',
        }}
      >
        <dt className="cx-muted">{t('screens.iacs.hq')}</dt>
        <dd style={{ margin: 0 }}>
          {`${loc.city}, ${loc.country}`}
        </dd>
        <dt className="cx-muted">{t('screens.iacs.founded')}</dt>
        <dd style={{ margin: 0 }} className="cx-num">
          {member.foundedYear}
        </dd>
        <dt className="cx-muted">{t('screens.iacs.status')}</dt>
        <dd style={{ margin: 0 }}>{loc.statusNote}</dd>
      </dl>
      {profile && costs && societyLoc ? (
        <div className="cx-stack-sm" data-testid="iacs-fee-profile">
          <Pill tone="info">{t('screens.iacs.inCaelusFeeTable')}</Pill>
          <dl
            style={{
              margin: 0,
              display: 'grid',
              gridTemplateColumns: 'minmax(0,38%) minmax(0,1fr)',
              gap: '4px 10px',
            }}
          >
            <dt className="cx-muted">{t('screens.iacs.feeFactor')}</dt>
            <dd style={{ margin: 0 }} className="cx-num">
              {`${fmtLocaleNum(profile.feeFactor, 2, locale)} ${t('screens.iacs.baseNote')}`}
            </dd>
            <dt className="cx-muted">{t('screens.iacs.annualFee')}</dt>
            <dd style={{ margin: 0 }} className="cx-num">
              {`${formattedSurveyFee}${baselineSuffix}`}
            </dd>
            <dt className="cx-muted">{t('screens.iacs.hscHull')}</dt>
            <dd style={{ margin: 0 }}>{societyLoc.hscCycle}</dd>
            <dt className="cx-muted">{t('screens.iacs.drydockInterval')}</dt>
            <dd style={{ margin: 0 }}>{societyLoc.dryDock}</dd>
            <dt className="cx-muted">{t('screens.iacs.waterjetNote')}</dt>
            <dd style={{ margin: 0 }}>{societyLoc.waterjet}</dd>
          </dl>
          <FreshnessBadge
            provenance={modelProvenance(
              pickLocaleText(
                { tr: 'CAELUS klas ücret tablosu', en: 'CAELUS class fee table' },
                locale
              ),
              ctx.now(),
              80
            )}
            evidence={{
              titleTr: pickLocaleText(
                { tr: `${member.abbr} — ücret katsayısı`, en: `${member.abbr} — fee multiplier` },
                locale
              ),
              formulaTr: pickLocaleText(
                {
                  tr: 'Yıllık klas sörvey ücreti = 18.500 € × boyut ölçeği × ücret katsayısı × senaryo çarpanı',
                  en: 'Annual class survey fee = 18,500 € × size scale × fee factor × scenario multiplier',
                },
                locale
              ),
              inputs: [
                {
                  labelTr: pickLocaleText({ tr: 'Ücret katsayısı', en: 'Fee factor' }, locale),
                  value: fmtLocaleNum(profile.feeFactor, 2, locale),
                },
                {
                  labelTr: pickLocaleText({ tr: 'Senaryo', en: 'Scenario' }, locale),
                  value: pickLocaleText({ tr: 'Baz (1,00)', en: 'Baseline (1.00)' }, locale),
                },
              ],
              resultLabelTr: pickLocaleText(
                { tr: 'Yıllık klas sörvey ücreti', en: 'Annual class survey fee' },
                locale
              ),
              resultValue: formattedSurveyFee,
              basisTr: pickLocaleText(
                {
                  tr: 'CAELUS klas ücret katsayısı tablosu (referans); gerçek teklifle değiştirin.',
                  en: 'CAELUS class fee multiplier table (reference); replace with official class quotations.',
                },
                locale
              ),
            }}
          />
        </div>
      ) : (
        <Note>{t('screens.iacs.noFeeRecord')}</Note>
      )}
      <Note>{`${t('screens.iacs.sources')} ${loc.sources.join(' · ')}`}</Note>
    </div>
  );
}

export const IacsScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<IacsScope>('current');
  const [selectedId, setSelectedId] = useState<string>('TL');
  const searchId = useId();

  const scopeOptions: readonly { value: IacsScope; labelTr: string }[] = [
    {
      value: 'current',
      labelTr: pickLocaleText(
        {
          tr: `Güncel üyeler (${IACS_CURRENT_MEMBERS.length})`,
          en: `Current members (${IACS_CURRENT_MEMBERS.length})`,
        },
        locale
      ),
    },
    {
      value: 'former',
      labelTr: pickLocaleText(
        {
          tr: `Eski üye (${IACS_FORMER_MEMBERS.length})`,
          en: `Former member (${IACS_FORMER_MEMBERS.length})`,
        },
        locale
      ),
    },
    {
      value: 'all',
      labelTr: pickLocaleText({ tr: 'Tümü', en: 'All', el: 'Όλα', fr: 'Tous' }, locale),
    },
  ];

  const rows = useMemo(() => {
    const q = query.trim();
    if (!q) return filterIacsMembers(IACS_MEMBERS, '', scope);
    // Match both engine fields and localized country/city labels
    const baseFiltered = filterIacsMembers(IACS_MEMBERS, '', scope);
    const qNorm = q.toLowerCase();
    return baseFiltered.filter((m) => {
      if (filterIacsMembers([m], q, scope).length > 0) return true;
      const loc = localizeIacsMember(m, locale);
      return `${m.abbr} ${loc.name} ${loc.city} ${loc.country} ${m.countryCode}`
        .toLowerCase()
        .includes(qNorm);
    });
  }, [query, scope, locale]);

  const selected = IACS_MEMBERS.find((m) => m.id === selectedId) ?? IACS_MEMBERS[0];
  const say = CLASS_FINDINGS[locale].iacs;
  const chosen = localizeIacsMember(selected, locale);
  useFinding({
    title: selected.status === 'member' ? say.member(chosen.name) : say.former(chosen.name),
    lead: say.seat(`${chosen.city}, ${chosen.country}`, selected.foundedYear),
  });

  return (
    <ScreenRoot testId="screen-iacs">
      <Section
        title={t('screens.iacs.title')}
        subtitle={pickLocaleText(
          {
            tr: "Uluslararası Klas Kuruluşları Birliği'nin (IACS) güncel üyeleri",
            en: 'Current members of the International Association of Classification Societies (IACS)',
          },
          locale
        )}
      >
        <Kpis
          testId="iacs-kpis"
          items={[
            {
              labelTr: pickLocaleText({ tr: 'Güncel üye', en: 'Current members' }, locale),
              value: String(IACS_CURRENT_MEMBERS.length),
              sub: 'IACS',
            },
            {
              labelTr: pickLocaleText({ tr: 'Ücret tablosunda', en: 'In fee table' }, locale),
              value: String(IACS_MEMBERS.filter((m) => m.caelusSocietyId).length),
              sub: pickLocaleText(
                { tr: 'CAELUS karşılaştırması', en: 'CAELUS benchmark' },
                locale
              ),
            },
          ]}
        />
        <Note>{t('screens.iacs.turkLoyduNote')}</Note>
      </Section>

      <Section title={t('screens.iacs.orgsTitle')}>
        <div className="cx-field">
          <label className="cx-label" htmlFor={searchId}>
            {t('screens.iacs.searchLabel')}
          </label>
          <input
            id={searchId}
            type="text"
            value={query}
            placeholder={t('screens.iacs.searchPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
        </div>
        <Segmented<IacsScope>
          label={pickLocaleText({ tr: 'Kapsam', en: 'Scope' }, locale)}
          value={scope}
          options={scopeOptions}
          onChange={setScope}
        />
        <div aria-live="polite" className="cx-note" data-testid="iacs-count">
          {t('screens.iacs.orgsShown', { shown: rows.length, total: IACS_MEMBERS.length })}
        </div>
        <DataTable<IacsMember>
          testId="iacs-table"
          caption={pickLocaleText({ tr: 'IACS üyeleri', en: 'IACS members' }, locale)}
          rows={rows}
          rowKey={(m) => m.id}
          rowProvenance={() => IACS_PROVENANCE}
          rowEvidence={iacsMemberEvidence}
          columns={[
            {
              key: 'name',
              headerTr: pickLocaleText({ tr: 'Kuruluş', en: 'Society' }, locale),
              widthPct: 38,
              render: (m) => {
                const loc = localizeIacsMember(m, locale);
                return (
                  <div style={{ overflowWrap: 'anywhere' }}>
                    <button
                      type="button"
                      className="cx-linkbtn"
                      aria-pressed={selected.id === m.id}
                      aria-label={pickLocaleText(
                        {
                          tr: `${m.abbr} ayrıntısını göster`,
                          en: `Show ${m.abbr} details`,
                        },
                        locale
                      )}
                      onClick={() => setSelectedId(m.id)}
                    >
                      <strong>{m.abbr}</strong>
                    </button>
                    <div className="cx-note">{loc.name}</div>
                  </div>
                );
              },
            },
            {
              key: 'hq',
              headerTr: pickLocaleText({ tr: 'Merkez', en: 'HQ' }, locale),
              widthPct: 26,
              render: (m) => {
                const loc = localizeIacsMember(m, locale);
                return (
                  <span style={{ overflowWrap: 'anywhere' }}>
                    {`${loc.city}, ${loc.country}`}
                  </span>
                );
              },
            },
            {
              key: 'year',
              headerTr: pickLocaleText({ tr: 'Kuruluş', en: 'Founded' }, locale),
              numeric: true,
              widthPct: 14,
              render: (m) => <span className="cx-num">{m.foundedYear}</span>,
            },
            {
              key: 'status',
              headerTr: pickLocaleText({ tr: 'Durum', en: 'Status' }, locale),
              widthPct: 22,
              render: (m) => (
                <Pill tone={m.status === 'member' ? 'ok' : 'warn'}>
                  {m.status === 'member'
                    ? pickLocaleText({ tr: 'Üye', en: 'Member' }, locale)
                    : pickLocaleText({ tr: 'Eski üye', en: 'Former' }, locale)}
                </Pill>
              ),
            },
          ]}
        />
        {rows.length === 0 ? <Note>{t('screens.iacs.noOrgMatch')}</Note> : null}
      </Section>

      <Section title={t('screens.iacs.selectedOrgTitle')}>
        <MemberDetail member={selected} />
      </Section>
    </ScreenRoot>
  );
};
