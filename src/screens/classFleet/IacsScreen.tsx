import React, { useId, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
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
  fmtNum,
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
import { IACS_PROVENANCE, iacsMemberEvidence } from './shared';

const SCOPE_OPTIONS: readonly { value: IacsScope; labelTr: string }[] = [
  { value: 'current', labelTr: `Güncel üyeler (${IACS_CURRENT_MEMBERS.length})` },
  { value: 'former', labelTr: `Eski üye (${IACS_FORMER_MEMBERS.length})` },
  { value: 'all', labelTr: 'Tümü' },
];

function MemberDetail({ member }: { member: IacsMember }) {
  const { t } = useI18n();
  const ctx = useCaelus();
  const profile = iacsFeeProfile(member);
  const costs = profile
    ? evaluateClassAndMaintenanceCosts({
        vessel: ctx.vessel,
        societyId: profile.id,
        scenario: 'baseline',
      })
    : null;
  return (
    <div className="cx-stack-sm" data-testid="iacs-detail" aria-live="polite">
      <div className="cx-between">
        <strong style={{ overflowWrap: 'anywhere' }}>
          {member.abbr} — {member.nameEn}
        </strong>
        <Pill tone={member.status === 'member' ? 'ok' : 'warn'}>{member.statusTr}</Pill>
      </div>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'minmax(0,38%) minmax(0,1fr)', gap: '4px 10px' }}>
        <dt className="cx-muted">{t('screens.iacs.hq')}</dt>
        <dd style={{ margin: 0 }}>
          {member.headquartersCity}, {member.countryTr}
        </dd>
        <dt className="cx-muted">{t('screens.iacs.founded')}</dt>
        <dd style={{ margin: 0 }} className="cx-num">
          {member.foundedYear}
        </dd>
        <dt className="cx-muted">{t('screens.iacs.status')}</dt>
        <dd style={{ margin: 0 }}>{member.statusNoteTr}</dd>
      </dl>
      {profile && costs ? (
        <div className="cx-stack-sm" data-testid="iacs-fee-profile">
          <Pill tone="info">{t('screens.iacs.inCaelusFeeTable')}</Pill>
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'minmax(0,38%) minmax(0,1fr)', gap: '4px 10px' }}>
            <dt className="cx-muted">{t('screens.iacs.feeFactor')}</dt>
            <dd style={{ margin: 0 }} className="cx-num">
              {fmtNum(profile.feeFactor, 2)} {t('screens.iacs.baseNote')}
            </dd>
            <dt className="cx-muted">{t('screens.iacs.annualFee')}</dt>
            <dd style={{ margin: 0 }} className="cx-num">
              {costs.annualClassSurveyEur.toLocaleString('tr-TR')} €
              {ctx.vessel ? ` (${ctx.vessel.name}, Baz plan)` : ' (varsayılan İDO EGE sınıfı, Baz plan)'}
            </dd>
            <dt className="cx-muted">{t('screens.iacs.hscHull')}</dt>
            <dd style={{ margin: 0 }}>{profile.hscBottomInspectionCycle}</dd>
            <dt className="cx-muted">{t('screens.iacs.drydockInterval')}</dt>
            <dd style={{ margin: 0 }}>{profile.dryDockIntervalTr}</dd>
            <dt className="cx-muted">{t('screens.iacs.waterjetNote')}</dt>
            <dd style={{ margin: 0 }}>{profile.waterjetRuleNoteTr}</dd>
          </dl>
          <FreshnessBadge
            provenance={modelProvenance('CAELUS klas ücret tablosu', ctx.now(), 80)}
            evidence={{
              titleTr: `${member.abbr} — ücret katsayısı`,
              formulaTr:
                'Yıllık klas sörvey ücreti = 18.500 € × boyut ölçeği × ücret katsayısı × senaryo çarpanı',
              inputs: [
                { labelTr: 'Ücret katsayısı', value: fmtNum(profile.feeFactor, 2) },
                { labelTr: 'Senaryo', value: 'Baz (1,00)' },
              ],
              resultLabelTr: 'Yıllık klas sörvey ücreti',
              resultValue: `${costs.annualClassSurveyEur.toLocaleString('tr-TR')} €`,
              basisTr: 'CAELUS klas ücret katsayısı tablosu (referans); gerçek teklifle değiştirin.',
            }}
          />
        </div>
      ) : (
        <Note>{t('screens.iacs.noFeeRecord')}</Note>
      )}
      <Note>{t('screens.iacs.sources')} {member.sourcesTr.join(' · ')}</Note>
    </div>
  );
}

export const IacsScreen: React.FC = () => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<IacsScope>('current');
  const [selectedId, setSelectedId] = useState<string>('TL');
  const searchId = useId();

  const rows = useMemo(() => filterIacsMembers(IACS_MEMBERS, query, scope), [query, scope]);
  const selected = IACS_MEMBERS.find((m) => m.id === selectedId) ?? IACS_MEMBERS[0];

  return (
    <ScreenRoot testId="screen-iacs">
      <Section
        title={t('screens.iacs.title')}
        subtitle="Uluslararası Klas Kuruluşları Birliği'nin (IACS) güncel üyeleri"
      >
        <Kpis
          testId="iacs-kpis"
          items={[
            { labelTr: 'Güncel üye', value: String(IACS_CURRENT_MEMBERS.length), sub: 'IACS' },
            {
              labelTr: 'Ücret tablosunda',
              value: String(IACS_MEMBERS.filter((m) => m.caelusSocietyId).length),
              sub: 'CAELUS karşılaştırması',
            },
          ]}
        />
        <Note>
          {t('screens.iacs.turkLoyduNote')}
        </Note>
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
        <Segmented<IacsScope> label="Kapsam" value={scope} options={SCOPE_OPTIONS} onChange={setScope} />
        <div aria-live="polite" className="cx-note" data-testid="iacs-count">
          {t('screens.iacs.orgsShown', { shown: rows.length, total: IACS_MEMBERS.length })}
        </div>
        <DataTable<IacsMember>
          testId="iacs-table"
          caption="IACS üyeleri"
          rows={rows}
          rowKey={(m) => m.id}
          rowProvenance={() => IACS_PROVENANCE}
          rowEvidence={iacsMemberEvidence}
          columns={[
            {
              key: 'name',
              headerTr: 'Kuruluş',
              widthPct: 38,
              render: (m) => (
                <div style={{ overflowWrap: 'anywhere' }}>
                  <button
                    type="button"
                    className="cx-linkbtn"
                    aria-pressed={selected.id === m.id}
                    aria-label={`${m.abbr} ayrıntısını göster`}
                    onClick={() => setSelectedId(m.id)}
                  >
                    <strong>{m.abbr}</strong>
                  </button>
                  <div className="cx-note">{m.nameEn}</div>
                </div>
              ),
            },
            {
              key: 'hq',
              headerTr: 'Merkez',
              widthPct: 26,
              render: (m) => (
                <span style={{ overflowWrap: 'anywhere' }}>
                  {m.headquartersCity}, {m.countryTr}
                </span>
              ),
            },
            {
              key: 'year',
              headerTr: 'Kuruluş',
              numeric: true,
              widthPct: 14,
              render: (m) => <span className="cx-num">{m.foundedYear}</span>,
            },
            {
              key: 'status',
              headerTr: 'Durum',
              widthPct: 22,
              render: (m) => (
                <Pill tone={m.status === 'member' ? 'ok' : 'warn'}>
                  {m.status === 'member' ? 'Üye' : 'Eski üye'}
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
